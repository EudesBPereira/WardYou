package expo.modules.appblock

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Rect
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Enforces WardYou's parental app-blocking policy on-device. Soft enforcement
 * only: when a blocked (or, in firewall/block-all mode, any non-allowed)
 * package comes to the foreground, it sends the user Home. No Device Admin /
 * real lock (out of scope).
 *
 * Firewall mode = block-all + a whitelist of allowed apps. To avoid bricking
 * the phone (and an infinite Home loop) it ALWAYS allows a small set of
 * essentials — the launcher itself, the dialer, Settings and system UI — on top
 * of WardYou and whatever the guardian allowed.
 *
 * Website blocking (added 2026-09-11): for a recognized browser app, also
 * reads the browser's OWN address-bar text (never page content, passwords, or
 * anything typed into a page) via canRetrieveWindowContent, and Home-kicks the
 * same way when it matches a blocked domain — independent of whether the
 * browser app itself is allowed, since the point is to allow the browser but
 * block specific sites inside it. See checkBlockedWebsite() below for the
 * documented limits of this approach (incognito tabs, in-app webviews,
 * unrecognized browsers are NOT reliably covered).
 */
class AppBlockAccessibilityService : AccessibilityService() {
  private var essentials: Set<String>? = null
  private var essentialsAt: Long = 0L
  @Volatile private var launchers: Set<String> = emptySet()
  private var browsersAt: Long = 0L

  // Apps capable of opening a web link — i.e. installed browsers, discovered
  // dynamically via PackageManager instead of a hardcoded list, so a browser
  // this code doesn't recognize by resource id is still IN SCOPE for
  // detection (best-effort fallback in findAddressBarText), just not
  // guaranteed to match. Resolved once and cached, like essentialAllow().
  private var browsers: Set<String>? = null

  // Debounce for the website check: TYPE_WINDOW_CONTENT_CHANGED fires in
  // bursts while a page loads (title, favicon, layout all changing); walking
  // the node tree on every single one is wasteful IF the walk already got a
  // usable answer. FIXED 2026-09-13 (field validation, Redmi: only 5/13
  // blocks fired, ~38%): the debounce used to stamp lastWebsiteCheckAt BEFORE
  // any of the three bail-outs below (no root yet, address bar not found, bar
  // text not URL-shaped e.g. still showing the previous host or the
  // "Pesquisar ou digitar URL" placeholder) — so a look that read NOTHING
  // useful burned the exact same 300ms as a look that read something. That
  // opens a blind window right at the start of navigation, which is exactly
  // when the address bar is mid-transition, and Chrome's content-changed
  // burst can be over by the time the window closes — no later event left to
  // retry on, so the block is silently missed for that page load.
  // Fix: track whether the LAST check actually read a host, and only that
  // case pays the full 300ms. A check that came up empty retries after a
  // much shorter 60ms instead, so it can catch the bar settling later within
  // the same burst without falling back to walking the tree on literally
  // every event (which is what the debounce exists to avoid — see class doc
  // for the "wasteful" note this preserves for the successful-read case).
  private var lastWebsiteCheckAt: Long = 0L
  private var lastWebsiteCheckReadHost: Boolean = false

  // Trailing re-check for the website block. FIXED 2026-12-20: a throttled
  // event (inside the debounce window) or a read that came up empty used to be
  // simply DROPPED, relying on "some later event will retry". When the address
  // bar's final text arrives in the last event of the burst, nothing retried
  // and the block was missed -- the real cause of the ~38% hit rate, together
  // with the userinfo bug in AppBlockWebsiteRules.extractHost (see there). Now
  // every dropped look schedules ONE trailing look on the main looper.
  private val mainHandler = Handler(Looper.getMainLooper())
  private var websiteRecheckPkg: String? = null
  private var websiteFailRetries: Int = 0
  private val websiteRecheck = Runnable {
    val pkg = websiteRecheckPkg
    websiteRecheckPkg = null
    if (pkg == null) return@Runnable
    try {
      if (AppBlockPrefs.isEnabled(applicationContext)) checkBlockedWebsite(pkg, null, fromRecheck = true)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "recheck de site ignorado: " + e.javaClass.simpleName)
    }
  }

  // Settings guard (anti-tamper): see checkSettingsGuard().
  private var lastGuardScanAt: Long = 0L
  private var lastGuardBlockAt: Long = 0L
  private var lastGuardOverlayAt: Long = 0L
  private var guardRecheckPkg: String? = null
  private val guardRecheck = Runnable {
    val pkg = guardRecheckPkg
    guardRecheckPkg = null
    if (pkg == null) return@Runnable
    try {
      if (AppBlockPrefs.isEnabled(applicationContext)) checkSettingsGuard(pkg, fromRecheck = true)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "recheck da guarda ignorado: " + e.javaClass.simpleName)
    }
  }
  @Volatile private var settingsPackages: Set<String> = GUARD_SETTINGS_PACKAGES

  // Screen-time tick: the only thing that notices time PASSING. Every other rule
  // waits for the child to switch windows, so a limit (or a bedtime) reached in the
  // middle of a video never fired. Usage is read off the main thread.
  private var usageThread: android.os.HandlerThread? = null
  private var usageHandler: Handler? = null
  private val usageTick = object : Runnable {
    override fun run() {
      try {
        checkForegroundApp()
      } catch (e: Exception) {
        Log.w(PARENTAL_LOG, "tick de uso ignorado: " + e.javaClass.simpleName)
      }
      usageHandler?.postDelayed(this, USAGE_TICK_MS)
    }
  }

  /** Runs on usageThread. */
  private fun checkForegroundApp() {
    if (!AppBlockPrefs.isEnabled(applicationContext)) return
    val power = getSystemService(POWER_SERVICE) as? android.os.PowerManager
    if (power?.isInteractive == false) return
    val front = AppBlockUsage.refresh(applicationContext)?.foreground ?: return
    mainHandler.post {
      try {
        // A panel already up means the app under it is being handled.
        if (AppBlockOverlay.currentPackage() == null && isPackageBlockedNow(front)) {
          Log.i(PARENTAL_LOG, "bloqueio com o app aberto pkg=$front semTempo=${AppBlockUsage.isOutOfTime(applicationContext, front)}")
          showBlockedOverlay(front) { performGlobalAction(GLOBAL_ACTION_HOME) }
        }
      } catch (e: Exception) {
        Log.w(PARENTAL_LOG, "bloqueio com o app aberto falhou: " + e.javaClass.simpleName)
      }
    }
  }

  private fun startUsageTick() {
    if (usageThread != null) return
    val t = android.os.HandlerThread("wardyou-usage").also { it.start() }
    usageThread = t
    usageHandler = Handler(t.looper).also { it.post(usageTick) }
  }

  // Debounce for the blocked-screen launch: kicking to Home is instant and
  // repeats freely, but relaunching our "app blocked" screen for every
  // accessibility event would spam the task stack (events fire in bursts).
  private var lastBlockedLaunchPkg: String? = null
  private var lastBlockedLaunchAt: Long = 0L

  companion object {
    /**
     * Live instance while the service is bound, so AppBlockModule can invoke
     * performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) for the antifurto "lock
     * the phone after a snatch" flow (Modo Guarda). Volatile: written from the
     * service lifecycle thread, read from the JS bridge thread.
     */
    @Volatile
    var instance: AppBlockAccessibilityService? = null
      private set

    /**
     * Until when WardYou's own App-info shortcut is trusted by the Settings
     * guard (see AppBlockSettingsGuard.decide). Process memory on purpose: it
     * dies with the process, never persists, and only AppBlockModule (i.e. the
     * WardYou app itself, never the child from outside) can set it.
     */
    @Volatile
    private var appInfoTrustedUntil: Long = 0L

    const val APP_INFO_TRUST_MS = 60_000L

    /** How late a limit may fire. Handler time stops in deep sleep: no wakeups. */
    private const val USAGE_TICK_MS = 20_000L

    fun trustAppInfoShortcut() {
      appInfoTrustedUntil = System.currentTimeMillis() + APP_INFO_TRUST_MS
      Log.i("wardyou-a11y", "guarda confianca app-info por ${APP_INFO_TRUST_MS}ms (atalho do proprio app)")
    }

    fun isAppInfoTrusted(now: Long = System.currentTimeMillis()): Boolean = now < appInfoTrustedUntil

    /** Best-effort map of browser package → its address bar's resource id.
     *  Chrome/Firefox/Edge confirmed against public documentation and
     *  community references; Samsung Internet/Opera/DuckDuckGo are lower
     *  confidence (not independently verified on a real device) — a wrong or
     *  stale id here just falls through to findUrlLikeNodeText's generic
     *  scan, it never crashes. Extend as new browsers are confirmed. */
    private val KNOWN_ADDRESS_BAR_IDS = mapOf(
      "com.android.chrome" to "url_bar",
      "com.chrome.beta" to "url_bar",
      "com.chrome.dev" to "url_bar",
      "com.chrome.canary" to "url_bar",
      "com.microsoft.emmx" to "url_bar", // Edge — Chromium-based, same id
      "com.brave.browser" to "url_bar", // Brave — Chromium-based, same id
      "com.opera.browser" to "url_field",
      "com.opera.browser.beta" to "url_field",
      "com.opera.mini.native" to "url_field",
      "org.mozilla.firefox" to "mozac_browser_toolbar_url_view",
      "org.mozilla.firefox_beta" to "mozac_browser_toolbar_url_view",
      "org.mozilla.fenix" to "mozac_browser_toolbar_url_view",
      "org.mozilla.focus" to "mozac_browser_toolbar_url_view",
      "com.duckduckgo.mobile.android" to "omnibarTextInput",
      "com.sec.android.app.sbrowser" to "location_bar_edit_text",
      "com.vivaldi.browser" to "url_bar",
      "com.kiwibrowser.browser" to "url_bar",
      "org.chromium.chrome" to "url_bar",
      "com.google.android.apps.chrome" to "url_bar",
      "com.brave.browser_beta" to "url_bar",
      "com.brave.browser_nightly" to "url_bar",
      "com.microsoft.emmx.beta" to "url_bar",
      "com.microsoft.emmx.dev" to "url_bar",
      "com.opera.gx" to "url_field",
      "com.opera.touch" to "url_field",
    )

    /** Full debounce after a check that DID read a host (matched or not) —
     *  the page's address bar is showing something stable; no need to
     *  re-walk on every content-changed tick in the same burst. */
    private const val WEBSITE_CHECK_DEBOUNCE_MS = 120L

    /** Short retry debounce after a check that read NOTHING usable (no root,
     *  no address-bar node, or text not URL-shaped yet). Deliberately much
     *  shorter than WEBSITE_CHECK_DEBOUNCE_MS so a failed look — most likely
     *  because the bar is mid-transition — gets another shot before the
     *  page's content-changed burst runs out of events. Not zero: still caps
     *  the worst case (an unrecognized browser repeatedly falling through to
     *  the bounded tree-walk fallback) at ~16 attempts/sec instead of one per
     *  event. */
    private const val WEBSITE_CHECK_RETRY_MS = 100L

    /** Max trailing re-reads after a look that read nothing (bar mid-transition),
     *  reset on every new window-state change / successful read. */
    private const val WEBSITE_MAX_FAIL_RETRIES = 4

    /** Settings guard: min gap between two content scans of a Settings window. */
    private const val GUARD_SCAN_MIN_MS = 200L

    /** After a guard block, ignore scans this long: the Back/Home transition
     *  still shows the old window for a moment and must not trigger a second kick. */
    private const val GUARD_COOLDOWN_MS = 700L
    private const val GUARD_AFTERMATH_MS = 2_500L

    /** Settings-like packages whose windows are scanned by the guard. The
     *  device's own Settings (resolved via ACTION_SETTINGS) is added at runtime. */
    private val GUARD_SETTINGS_PACKAGES = setOf(
      "com.android.settings",
      "com.miui.securitycenter", // MIUI "Gerenciar apps" / app detail + force stop
      "com.samsung.android.settings",
    )

    /** Package-installer windows: the "uninstall this app?" prompt. */
    private val GUARD_INSTALLER_PACKAGES = setOf(
      "com.google.android.packageinstaller",
      "com.android.packageinstaller",
      "com.miui.packageinstaller",
      "com.miui.global.packageinstaller", // global ROMs (Redmi Note 10)
      "com.samsung.android.packageinstaller",
    )

    /** Logcat tag for website-block diagnosis — same tag the accessibility
     *  status probe already logs under (see AppBlockModule.A11Y_LOG):
     *  `adb logcat -s wardyou-a11y`. Deliberately NOT logging the visited
     *  host/URL itself (personal data) — only whether a read succeeded, and
     *  whether it matched a blocked rule. */
    private const val GOOGLE_APP = "com.google.android.googlequicksearchbox"
    private const val LOG_TAG = AppBlockModule.A11Y_LOG

    /** Logcat tag for the parental-sync -> enforcement chain: `adb logcat -s wardyou-parental`. */
    const val PARENTAL_LOG = "wardyou-parental"

    /** A panel younger than this is NOT dismissed by a launcher event: the
     *  kick-out's own Home transition fires one right after the panel shows,
     *  and the panel is meant to ride through it. A HOME the child presses
     *  later is well past this. */
    private const val OVERLAY_HOME_GRACE_MS = 1500L

    /** How long the resolved essentials/browsers sets are trusted. They used to
     *  be resolved ONCE per service lifetime: change the default launcher (or
     *  install a browser) and the cached set went stale -- a Home-kick that
     *  lands on a launcher that is NOT in the set is blocked and kicked Home
     *  again, i.e. the infinite loop the essentials exist to prevent. */
    private const val PACKAGE_CACHE_TTL_MS = 5 * 60 * 1000L

    /** Never-block packages that PackageManager intent resolution does not
     *  reliably return: the in-call UI (a SEPARATE package from the dialer on
     *  AOSP/MIUI/Samsung -- an incoming call screen kicked to Home means the
     *  child cannot answer, nor a guardian reach them), emergency/cell-broadcast
     *  alerts (public warnings), and the runtime-permission dialogs (otherwise
     *  an allowed app can never be granted a permission in firewall mode).
     *  Non-installed names are harmless: this is only a set-membership test. */
    private val ALWAYS_ALLOW_PACKAGES = setOf(
      "com.android.incallui",
      "com.samsung.android.incallui",
      "com.google.android.dialer",
      "com.android.phone",
      "com.android.server.telecom",
      "com.android.emergency",
      "com.android.cellbroadcastreceiver",
      "com.google.android.cellbroadcastreceiver",
      "com.android.permissioncontroller",
      "com.google.android.permissioncontroller",
      "com.lbe.security.miui",
    )
  }

  /** Throttle for the "is the shield still up?" check in onAccessibilityEvent. */
  private var lastShieldCheckAt: Long = 0L

  /**
   * FIXED 2026-09-11 (field bug, Redmi Note 10 / MIUI / Android 12): `instance`
   * used to be published ONLY from onServiceConnected(). That callback is not
   * guaranteed for every live instance — after the package is replaced
   * (reinstall / `-r` update) the system re-binds this service and starts
   * delivering onAccessibilityEvent WITHOUT re-running onServiceConnected.
   * The result was a service that was demonstrably bound and enforcing
   * (`dumpsys accessibility` → "Bound services:{…}", "Crashed services:{}",
   * Chrome getting kicked to Home) while AppBlockModule read `instance == null`
   * and the child's panel announced "Acessibilidade desligada" — and the
   * heartbeat told the guardian their shield was down. A false alarm about
   * protection is the same failure as a false all-clear: it trains people to
   * ignore the warning.
   *
   * onCreate() IS guaranteed for every instance the system constructs, so the
   * liveness marker is published here, re-asserted on every event (see
   * onAccessibilityEvent), and still cleared in onDestroy — a crashed/destroyed
   * service still reads as dead, which is what commit a15bfe4 was after.
   */
  override fun onCreate() {
    super.onCreate()
    instance = this
    bootstrapKeepAlive()
    startUsageTick()
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
    bootstrapKeepAlive()
    // Adult list decoded in the background as soon as the service is up, so the
    // first browser visit already has it (never decoded on this thread).
    if (AppBlockPrefs.isBlockAdult(applicationContext)) AppBlockAdultFilter.preload(applicationContext)
  }

  /**
   * The shield (and its watchdog) must NOT depend on the RN app being alive:
   * the guardian closes WardYou, the OEM kills the process, and enforcement
   * used to die with it. This service is OS-bound and survives/rebinds on its
   * own, so IT is the right owner of the keep-alive — start both from here
   * whenever a policy is active. Idempotent, and called from both lifecycle
   * entry points for the same reason `instance` is: onServiceConnected alone
   * is not guaranteed to run after a package replace.
   */
  private fun bootstrapKeepAlive() {
    try {
      if (AppBlockPrefs.isEnabled(applicationContext)) {
        AppBlockShieldService.start(applicationContext)
        AppBlockWatchdog.schedule(applicationContext)
      }
    } catch (e: Exception) {
      // Never let keep-alive bookkeeping take down the service itself — the
      // throttled self-heal in onAccessibilityEvent retries within a minute.
    }
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    usageHandler?.removeCallbacksAndMessages(null)
    usageHandler = null
    usageThread?.quitSafely()
    usageThread = null
    AppBlockOverlay.hide(this)
    super.onDestroy()
  }

  /**
   * Crash guard: any exception escaping onAccessibilityEvent kills the whole
   * app process, and the system then parks a crashed accessibility service in
   * "Crashed services" without re-binding it (see AppBlockBootReceiver doc) --
   * enforcement stays dead until a force-stop/reboot. One bad event (a
   * SharedPreferences hiccup, a node that went stale, an OEM quirk) must cost
   * that single event, never the protection.
   */
  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    try {
      handleAccessibilityEvent(event)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "evento de acessibilidade ignorado: " + e.javaClass.simpleName)
    }
  }

  private fun handleAccessibilityEvent(event: AccessibilityEvent?) {
    // Receiving an event is the strongest possible proof this instance is
    // alive and enforcing — stronger than any lifecycle callback. Re-assert
    // the liveness marker so a missed onServiceConnected (package replace, see
    // onCreate) can never make a working enforcer read as dead. Plain
    // reference compare on a @Volatile field: no write in the common case.
    if (instance !== this) instance = this

    val packageName = event?.packageName?.toString() ?: return
    if (packageName == applicationContext.packageName) {
      // The child opened WardYou itself over the panel (to ask for time or type
      // an offline release code). WardYou is always allowed, but this early
      // return used to skip dismissStaleOverlay, so the panel covered the app
      // until its 30s timer (Redmi, 2026-12-22). Only the activity counts: the
      // panel is our own window too, and its events must not dismiss it.
      if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
        event.className?.toString() == "$packageName.MainActivity" &&
        AppBlockOverlay.currentPackage() != null &&
        AppBlockOverlay.currentAgeMs() >= OVERLAY_HOME_GRACE_MS
      ) {
        AppBlockOverlay.hide(this, "crianca abriu o WardYou")
      }
      return
    }

    // Housekeeping for a panel that is already up -- BEFORE the enabled check
    // and BEFORE every essentials/allow early-return below: the launcher (HOME)
    // is an essential, so its events used to return at essentialAllow() without
    // ever touching the panel, which is why HOME left it covering the launcher.
    dismissStaleOverlay(packageName, event.eventType)

    if (!AppBlockPrefs.isEnabled(applicationContext)) return

    // Settings guard FIRST: Settings is an essential app (never app-blocked),
    // so every branch below would return before looking at it. Only Settings /
    // installer packages ever reach the content scan -- one set lookup for the
    // rest. When the guardian turned the control off, isEnabled is false and
    // the line above already returned: that is the guardian's way through.
    val guardKind = guardKindFor(packageName)
    if (guardKind != null) {
      if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED ||
        event.eventType == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED
      ) {
        if (checkSettingsGuard(packageName, kind = guardKind)) return
        // The refused uninstall prompt keeps sending events while it closes. The
        // installer is also a not-allowed app, so they replaced "Protected setting"
        // with "Package installer isn't allowed. Ask to unlock".
        if (guardKind == AppBlockSettingsGuard.KIND_INSTALLER &&
          System.currentTimeMillis() - lastGuardBlockAt < GUARD_AFTERMATH_MS
        ) return
      }
    }

    if (event.eventType == AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED) {
      // TYPE_WINDOW_CONTENT_CHANGED fires for EVERY foreground app's UI
      // updates (typing, scrolling, a video's progress bar) — far too chatty
      // to run the full app-level evaluation below on every one. Route it
      // through the website check ONLY (a cheap set lookup for anything
      // that isn't a browser), and leave the rest of this method — the
      // app-level enforcement — gated to TYPE_WINDOW_STATE_CHANGED, exactly
      // as before this feature existed.
      if (essentialAllow().contains(packageName)) return
      if (browserPackages().contains(packageName)) checkBlockedWebsite(packageName, event)
      return
    }

    // Cheap self-heal (throttled to 1/min): if an OEM task killer stopped the
    // shield/watchdog while this service kept running, bring them back. This
    // runs on real user activity, so it costs nothing when the phone is idle.
    val nowMs = System.currentTimeMillis()
    if (nowMs - lastShieldCheckAt > 60_000L) {
      lastShieldCheckAt = nowMs
      AppBlockShieldService.start(applicationContext)
      AppBlockWatchdog.schedule(applicationContext)
    }
    if (essentialAllow().contains(packageName)) return
    if (isLauncherFeed(packageName, event.className)) return

    // Website block, checked on the window-state-changed transition too (a
    // blocked tab already showing the instant the browser comes to the
    // foreground, without waiting for the first content-changed tick).
    // Independent of the app-level checks below: a browser can be a fully
    // allowed app and still have specific sites blocked inside it.
    if (browserPackages().contains(packageName)) {
      websiteFailRetries = 0 // a new window: the bar gets a fresh set of retries
      if (checkBlockedWebsite(packageName, event)) return
    }

    if (isPackageBlockedNow(packageName)) {
      Log.i(PARENTAL_LOG, "bloqueio ao abrir pkg=$packageName semTempo=${AppBlockUsage.isOutOfTime(applicationContext, packageName)}")
      // Overlay FIRST, then Home. Order matters on MIUI/HyperOS: going Home
      // starts a window transition, and adding a window DURING that transition
      // is what throws BadTokenException / gets the overlay dismissed. Adding
      // it over the (still-stable) blocked app's window, then kicking Home as a
      // backstop, avoids that race. The overlay (accessibility type) stays on
      // top through the Home transition, so the block is still enforced.
      // `onShown` fires after the add attempt (success or fail) → Home always
      // runs, so enforcement never depends on the overlay succeeding.
      showBlockedOverlay(packageName) { performGlobalAction(GLOBAL_ACTION_HOME) }
    }
  }

  /**
   * On stock-like Android (Pixel, Motorola) the Google feed lives INSIDE the
   * launcher, but its window reports the Google app. Going HOME after a block
   * raised a second one: the child who opened YouTube read "Google is not
   * allowed now" over the home screen (measured on 2026-12-21). The real Google
   * app is an activity; the embedded feed is not.
   */
  private fun isLauncherFeed(packageName: String, className: CharSequence?): Boolean {
    if (packageName != GOOGLE_APP) return false
    val cls = className?.toString() ?: return true
    return try {
      packageManager.getActivityInfo(ComponentName(packageName, cls), 0)
      false
    } catch (e: PackageManager.NameNotFoundException) {
      true
    }
  }

  /**
   * The single source of truth for "is this package blocked RIGHT NOW?",
   * shared by the event handler (to block) and by the overlay housekeeping (to
   * decide whether a panel already on screen is still justified). Extracted
   * 2026-12-20: the same rule used to live inline in the handler only, so
   * nothing could ask it again when the rules changed under a visible panel.
   *
   * Time rules are re-evaluated natively on every call (device clock), so they
   * hold with the RN app closed — the cached JS decision alone would freeze:
   * a sleep window would never start, a temp allow would never expire, and
   * (since 2026-09-11) a TIMED remote pause would never lift. This is
   * load-bearing, not just a self-heal nicety: enforcementLogic.ts stops
   * collapsing `whitelistedPackages` to a stale snapshot for hard-block
   * causes that are natively self-checkable (sleep window, schedule
   * block-all window, timed pause), relying on THIS check to gate them
   * instead — so it must cover every one of those causes, or a normally
   * whitelisted app would be let straight through during an active one.
   */
  private fun isPackageBlockedNow(packageName: String): Boolean {
    if (essentialAllow().contains(packageName)) return false
    // MIUI puts App info / autostart / battery saver inside "Seguranca"
    // (com.miui.securitycenter), which the firewall blocks like any app --
    // and with it WardYou's own "fix this permission" shortcuts (seen on the
    // Redmi, 2026-12-20). For the ~60s after WARDYOU opened such a page it
    // passes; the Settings guard above still refuses the dangerous dialogs.
    if (isAppInfoTrusted() && settingsPackages.contains(packageName)) return false
    // The guardian freed the phone with an offline code: above every app rule,
    // limit and schedule, the same way a temp allow pierces a hard block.
    if (AppBlockTimeRules.isOfflineReleaseActive(applicationContext)) return false
    val hardBlockNow = AppBlockTimeRules.isHardBlockActive(applicationContext) ||
      AppBlockTimeRules.isPauseActive(applicationContext)
    val tempAllowed = AppBlockTimeRules.activeTempAllows(applicationContext)

    if (tempAllowed.contains(packageName)) return false // temp grant pierces even a hard block

    // Daily / per-app / entertainment limit, against today's real usage.
    if (AppBlockUsage.isOutOfTime(applicationContext, packageName)) return true

    val whitelisted = AppBlockPrefs.whitelistedPackages(applicationContext).contains(packageName)
    // During sleep/schedule the whitelist collapses (only WardYou + live temp
    // allows survive) — same rule as computeEnforcementState's hardBlock.
    if (whitelisted && !hardBlockNow) return false

    return hardBlockNow ||
      AppBlockPrefs.isBlockAll(applicationContext) ||
      AppBlockPrefs.blockedPackages(applicationContext).contains(packageName)
  }

  /** Is the panel currently on screen still justified by the CURRENT rules?
   *  A panel for an app: only while that app is still blocked. A panel for a
   *  blocked website: only while enforcement is on and there are blocked sites
   *  (the page itself can't be re-read from here, and the browser is usually a
   *  whitelisted app, so judging it as an app would wrongly drop the panel on
   *  every sync). Never says "no" for a package that is still blocked. */
  private fun overlayJustified(pkg: String): Boolean {
    if (!AppBlockPrefs.isEnabled(applicationContext)) return false
    // The guard panel is for a SCREEN of Settings (an essential app, never
    // "blocked"): it is justified for as long as enforcement is on.
    if (AppBlockOverlay.currentIsGuard()) return true
    if (AppBlockOverlay.currentIsWebsite()) {
      return AppBlockPrefs.hasWebsiteFiltering(applicationContext)
    }
    return isPackageBlockedNow(pkg)
  }

  /**
   * Called by AppBlockModule.setEnforcementState right after new rules are
   * written (same process as the JS runtime, so the prefs it just wrote are
   * visible). Recolhe the panel on screen when the rules now allow its package
   * (guardian's "liberar por 1h", app whitelisted, enforcement turned off...)
   * -- it used to stay up until the 30s auto-dismiss. Does nothing for a
   * package that is STILL blocked: same predicate as the one that blocks.
   * Safe from any thread (the removal itself is posted to the main thread).
   */
  fun reevaluateOverlay(reason: String) {
    val pkg = AppBlockOverlay.currentPackage()
    if (pkg == null) {
      Log.i(PARENTAL_LOG, "reavaliacao: nenhum overlay na tela (motivo=$reason)")
      // The other direction: the new rules may block what is open RIGHT NOW. A
      // game or a video raises no window event, so "pause now" waited for the
      // next tick (up to 20 s of extra play). Look immediately.
      usageHandler?.let {
        it.removeCallbacks(usageTick)
        it.post(usageTick)
      }
      return
    }
    val justified = try {
      overlayJustified(pkg)
    } catch (e: Exception) {
      true // can't tell: leave it up, never open a hole on a hiccup
    }
    Log.i(PARENTAL_LOG, "reavaliacao: overlay pkg=$pkg justificado=$justified (motivo=$reason)")
    if (!justified) AppBlockOverlay.hide(this, "regra mudou: $reason")
  }

  /**
   * Overlay housekeeping, run on EVERY event (cheap: one volatile read when no
   * panel is up). Brings the panel down when it is no longer justified (the
   * rules changed and the event is the first sign of it) and when the child
   * moved on:
   *  - reached a launcher (HOME). Launchers are essentials, so they used to
   *    return early and never reached any hide logic -- the panel (a focused
   *    application overlay) kept covering the launcher until the 30s timer.
   *  - or moved to another app that is allowed (a blocked one replaces the
   *    panel itself through show()).
   * Only on WINDOW_STATE_CHANGED, and not within OVERLAY_HOME_GRACE_MS of the
   * panel finishing rendering: the kick-out's OWN Home transition fires a
   * launcher event right after the panel appears, and the panel is meant to
   * ride through it. Notification shade / system UI never dismiss it (they are
   * not "the child left"), so a blocked app can't be exposed by pulling the shade.
   */
  private fun dismissStaleOverlay(packageName: String, eventType: Int) {
    val shown = AppBlockOverlay.currentPackage() ?: return
    if (!overlayJustified(shown)) {
      AppBlockOverlay.hide(this, "nao justificado mais (evento de $packageName)")
      return
    }
    if (eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    if (packageName == shown) return
    if (AppBlockOverlay.currentAgeMs() < OVERLAY_HOME_GRACE_MS) return
    val wentHome = launcherPackages().contains(packageName)
    val movedToAllowedApp = !essentialAllow().contains(packageName) && !isPackageBlockedNow(packageName)
    if (wentHome || movedToAllowedApp) {
      AppBlockOverlay.hide(
        this,
        if (wentHome) "crianca foi para o launcher ($packageName)" else "crianca foi para app liberado ($packageName)",
      )
    }
  }

  /** Shows the native "app blocked" overlay, then runs `onShown` (used to kick
   *  Home as a backstop after the overlay has attached). Debounced per package
   *  so event bursts from a single launch attempt don't re-animate it — but the
   *  backstop still fires each time so a debounced repeat is never left
   *  un-blocked. */
  private fun showBlockedOverlay(blockedPkg: String, website: Boolean = false, onShown: () -> Unit) {
    val now = System.currentTimeMillis()
    if (blockedPkg == lastBlockedLaunchPkg && now - lastBlockedLaunchAt < 5000L) {
      onShown()
      return
    }
    lastBlockedLaunchPkg = blockedPkg
    lastBlockedLaunchAt = now
    val pm = applicationContext.packageManager
    val label = try {
      pm.getApplicationLabel(pm.getApplicationInfo(blockedPkg, 0)).toString()
    } catch (e: Exception) {
      // No QUERY_ALL_PACKAGES (removed 2026-12-06): a package without a
      // launcher icon is not visible to getApplicationInfo. Show a readable
      // guess ("com.google.android.gms" -> "Gms"), never the dotted id.
      blockedPkg.substringAfterLast('.').replace('_', ' ').replace('-', ' ').trim()
        .replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
        .ifBlank { blockedPkg }
    }
    // Say "time is up" only when time is the ONLY thing in the way: an app the
    // guardian never allowed stays closed no matter how much time is granted.
    val hardBlock = AppBlockTimeRules.isHardBlockActive(applicationContext) || AppBlockTimeRules.isPauseActive(applicationContext)
    val outOfTime = if (!website && !hardBlock && AppBlockPrefs.whitelistedPackages(applicationContext).contains(blockedPkg))
      AppBlockUsage.outOfTimeBy(applicationContext, blockedPkg) else null
    AppBlockOverlay.show(this, blockedPkg, label, onShown, website, outOfTime = outOfTime)
  }

  /** Never-block set: the launcher, dialer, Settings, system UI + our own app.
   *  Resolved once and cached (perf; onAccessibilityEvent fires constantly). */
  private fun essentialAllow(): Set<String> {
    val cachedEssentials = essentials
    val nowMs = System.currentTimeMillis()
    if (cachedEssentials != null && nowMs - essentialsAt < PACKAGE_CACHE_TTL_MS) return cachedEssentials
    val pm = applicationContext.packageManager
    val set = HashSet<String>()
    set.addAll(ALWAYS_ALLOW_PACKAGES)
    set.addAll(AppBlockCategories.SYSTEM_DIALOG_PACKAGES)
    set.add(applicationContext.packageName)
    // EVERY installed launcher, not just the current default (see
    // PACKAGE_CACHE_TTL_MS): a Home-kick that lands on a launcher outside this
    // set loops forever. Deliberately NOT done for ACTION_DIAL: third-party
    // apps (VoIP, messengers) also register for it and would become unblockable.
    val homes = HashSet<String>()
    addAllHandlers(pm, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), homes)
    resolvePackage(pm, Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME))?.let { homes.add(it) }
    set.addAll(homes)
    launchers = homes
    set.add("com.android.systemui")
    set.add("android")
    // Keyboards are system, never "an app": blocking Gboard made typing
    // impossible in every app (AppBlockCategories.keyboardPackages).
    set.addAll(AppBlockCategories.keyboardPackages(applicationContext))
    resolvePackage(pm, Intent(Intent.ACTION_DIAL))?.let { set.add(it) }
    resolvePackage(pm, Intent("android.intent.action.CALL_BUTTON"))?.let { set.add(it) }
    // Settings itself must never be blocked — otherwise, once firewall mode is on,
    // there is no way to get back into Accessibility/Usage-Access settings to fix
    // permissions. Resolved via intent (not hardcoded "com.android.settings") since
    // OEM skins (Samsung, Xiaomi, etc.) ship their own Settings package.
    val settingsPkg = resolvePackage(pm, Intent(Settings.ACTION_SETTINGS))
    settingsPkg?.let { set.add(it) }
    settingsPackages = if (settingsPkg != null) GUARD_SETTINGS_PACKAGES + settingsPkg else GUARD_SETTINGS_PACKAGES
    essentials = set
    essentialsAt = nowMs
    return set
  }

  /** Installed launchers (HOME handlers) -- a subset of [essentialAllow], kept
   *  separately so "the child pressed HOME" can be told apart from "the child
   *  opened Settings / pulled the shade". Refreshed with the essentials cache. */
  private fun launcherPackages(): Set<String> {
    essentialAllow() // (re)populates `launchers` when the cache is cold/expired
    return launchers
  }

  /** Adds the package of every activity able to handle `intent` to `into`. */
  private fun addAllHandlers(pm: PackageManager, intent: Intent, into: MutableSet<String>) {
    try {
      for (ri in pm.queryIntentActivities(intent, 0)) {
        val pkg = ri.activityInfo?.packageName
        if (pkg != null) into.add(pkg)
      }
    } catch (e: Exception) {
      // best-effort: the default-handler resolution below still runs
    }
  }

  private fun resolvePackage(pm: PackageManager, intent: Intent): String? {
    return try {
      pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
    } catch (e: Exception) {
      null
    }
  }

  // --- Settings guard (anti-tamper) -------------------------------------
  //
  // WHY (proven on a Redmi Note 10, MIUI 12 / Android 12, 2026-12-20):
  // `am force-stop com.wardyou.app` -- i.e. Configuracoes -> Apps -> WardYou ->
  // "Forcar parada" -- makes Android REMOVE this accessibility service from
  // enabled_accessibility_services (accessibility_enabled=0). Every block then
  // vanishes. "Desinstalar", "Limpar dados", turning the service off in
  // Acessibilidade, or deactivating the device admin do the same or worse.
  // Settings is an essential app (never app-blocked), so nothing stopped it.
  //
  // Like Kids360/Qustodio/Family Link, while the control is ON we refuse ONLY
  // the screens that can switch the protection off (classification in
  // AppBlockSettingsGuard, spec + tests in settingsGuard.ts): the WardYou app-
  // info page (and its storage page), WardYou's own accessibility detail page
  // and "Stop?" dialog, the device-admin DEACTIVATE page, and the installer's
  // uninstall prompt. Everything else in Settings (Wi-Fi, battery, the general
  // accessibility list...) stays usable. We press Back first (so reopening
  // Settings from the launcher does not resume on the same screen and loop),
  // then show the panel and go Home.
  //
  // The guardian's way through: policy isEnabled=false -> AppBlockPrefs.isEnabled
  // false -> handleAccessibilityEvent returns before reaching here. No other
  // "guardian authorized" signal exists on the device (no PIN), so none is used.
  //
  // WardYou's own "open Settings to grant a permission" shortcuts land on App
  // info. They go through AppBlockModule.openAppSettings, which opens a ~60s
  // trusted window (trustAppInfoShortcut): App info passes, but the force-stop /
  // clear-data CONFIRMATION dialog is still refused, and accessibility detail,
  // device admin and uninstall are never trusted (AppBlockSettingsGuard.decide).

  private fun guardKindFor(packageName: String): String? {
    essentialAllow() // cached; keeps the resolved device Settings package fresh in settingsPackages
    return when {
    settingsPackages.contains(packageName) -> AppBlockSettingsGuard.KIND_SETTINGS
    GUARD_INSTALLER_PACKAGES.contains(packageName) -> AppBlockSettingsGuard.KIND_INSTALLER
    else -> null
    }
  }

  /** True when the window was a guarded screen and the kick-out was performed. */
  private fun checkSettingsGuard(packageName: String, kind: String? = null, fromRecheck: Boolean = false): Boolean {
    val windowKind = kind ?: guardKindFor(packageName) ?: return false
    val now = System.currentTimeMillis()
    if (now - lastGuardBlockAt < GUARD_COOLDOWN_MS) return false
    val sinceScan = now - lastGuardScanAt
    if (!fromRecheck && sinceScan < GUARD_SCAN_MIN_MS) {
      // Throttled, not dropped: a detail page paints in several events and the
      // dangerous text can arrive in the last one.
      scheduleGuardRecheck(packageName, GUARD_SCAN_MIN_MS - sinceScan + 30L)
      return false
    }
    lastGuardScanAt = now

    val root = rootInActiveWindow ?: return false
    try {
      // Only the window that is really on top: never kick for a Settings window
      // that is merely in the background / in a split pane.
      if (root.packageName?.toString() != packageName) return false
      // Cheap gate (one IPC): does the window mention the app name?
      val named = try {
        root.findAccessibilityNodeInfosByText("WardYou")
      } catch (e: Exception) {
        null
      }
      var mentionsApp = !named.isNullOrEmpty()
      named?.forEach { it.recycle() }
      val texts = ArrayList<String>()
      if (!mentionsApp) {
        // "Not found" is not proof: on stock Android 14 App info is a Compose page
        // (SpaActivity), whose nodes do not answer that search, so force stop and
        // uninstall were wide open there (emulator, 2026-12-26). Read the window.
        // Bounded (700 nodes) and throttled, and only in Settings / the installer.
        collectTexts(root, 0, intArrayOf(700), texts)
        mentionsApp = texts.any { it.contains("wardyou", ignoreCase = true) }
      }
      // Trusted window (WardYou itself opened App info): the force-stop /
      // clear-data confirmation dialog does NOT carry the app name, so the
      // window is read even without it -- only for those ~60s, only Settings.
      val trusted = windowKind == AppBlockSettingsGuard.KIND_SETTINGS && isAppInfoTrusted(now)
      if (!mentionsApp && !trusted) return false

      if (texts.isEmpty()) collectTexts(root, 0, intArrayOf(700), texts)
      val screen = AppBlockSettingsGuard.decide(
        texts,
        windowKind,
        listOf(applicationContext.getString(R.string.app_block_service_description)),
        listOf(
          applicationContext.getString(R.string.app_block_admin_description),
          applicationContext.getString(R.string.app_block_admin_disable_warning),
          applicationContext.getString(R.string.antifurto_admin_description),
          applicationContext.getString(R.string.antifurto_admin_disable_warning),
          // Handed over by US to the system dialogs, so in the app's language.
          AppBlockLang.text(applicationContext, R.string.app_block_admin_description),
          AppBlockLang.text(applicationContext, R.string.app_block_admin_disable_warning),
          AppBlockLang.text(applicationContext, R.string.antifurto_admin_description),
          AppBlockLang.text(applicationContext, R.string.antifurto_admin_disable_warning),
        ),
        trusted,
        AppBlockSystemLabels.get(applicationContext),
      )
      if (screen == null) {
        if (!mentionsApp) {
          // Trusted read of a page without the app name (a dialog, or another
          // Settings page): logged so the real OEM dialog texts can be checked.
          Log.d(LOG_TAG, "guarda pkg=$packageName confianca=true sem-nome textos=${texts.take(8).joinToString("|") { it.take(40) }}")
          return false
        }
        // The app is named on this screen but nothing dangerous (yet): the
        // page may still be painting, look once more shortly. In the trusted
        // window, log what was read: OEM dialog texts (MIUI) are unverified.
        Log.d(
          LOG_TAG,
          "guarda pkg=$packageName tela=nenhuma acao=liberado recheck=$fromRecheck confianca=$trusted" +
            (if (trusted) " textos=${texts.take(12).joinToString("|") { it.take(40) }}" else ""),
        )
        if (!fromRecheck) scheduleGuardRecheck(packageName, 350L)
        return false
      }

      // Not `now`: that was taken before reading the window. When the read takes longer
      // than the cooldown (slow phone, big page), the next queued event was past it
      // already and kicked twice, 21 ms apart (emulator, 2026-12-26).
      lastGuardBlockAt = System.currentTimeMillis()
      Log.i(LOG_TAG, "guarda pkg=$packageName tela=$screen confianca=$trusted acao=BLOQUEOU (Back+Home+painel)")
      performGlobalAction(GLOBAL_ACTION_BACK)
      showGuardOverlay(packageName) { performGlobalAction(GLOBAL_ACTION_HOME) }
      return true
    } finally {
      root.recycle()
    }
  }

  private fun scheduleGuardRecheck(packageName: String, delayMs: Long) {
    if (guardRecheckPkg != null) return
    guardRecheckPkg = packageName
    mainHandler.postDelayed(guardRecheck, delayMs)
  }

  private fun showGuardOverlay(packageName: String, onShown: () -> Unit) {
    val now = System.currentTimeMillis()
    if (now - lastGuardOverlayAt < 3000L && AppBlockOverlay.currentIsGuard()) {
      onShown() // panel still up from a moment ago: only the Home backstop
      return
    }
    lastGuardOverlayAt = now
    AppBlockOverlay.show(this, packageName, "", onShown, website = false, guard = true)
  }

  /** text + contentDescription of every node, bounded by depth and a node
   *  budget so a long Settings list cannot make this expensive. */
  private fun collectTexts(node: AccessibilityNodeInfo, depth: Int, budget: IntArray, out: MutableList<String>) {
    if (depth > 30 || budget[0] <= 0) return
    budget[0]--
    node.text?.toString()?.let { if (it.isNotBlank() && it.length <= 1000) out.add(it) }
    node.contentDescription?.toString()?.let { if (it.isNotBlank() && it.length <= 1000) out.add(it) }
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      try {
        collectTexts(child, depth + 1, budget, out)
      } finally {
        child.recycle()
      }
      if (budget[0] <= 0) return
    }
  }

  // --- Website blocking -----------------------------------------------
  //
  // HONEST SCOPE (read this before trusting a "site blocked" claim on a real
  // device): this reads a browser's OWN address bar via accessibility, the
  // same technique competitor apps (Kids360 etc.) use. It has real holes:
  //  - An unrecognized browser (not in KNOWN_ADDRESS_BAR_IDS) falls back to a
  //    heuristic scan (findUrlLikeNodeText) that may miss or, rarely, grab
  //    the wrong node.
  //  - A private/incognito tab was NOT verified on-device to be covered or
  //    not — Chrome's incognito blocks SCREENSHOTS (FLAG_SECURE-like), but
  //    that is a different mechanism than hiding content from an
  //    accessibility service, and nothing found says Chrome does the latter
  //    for its own address bar. Treat as "probably still works" until
  //    confirmed on a real device, not as guaranteed.
  //  - A site opened inside ANOTHER app's built-in browser (e.g. Instagram's
  //    in-app webview) is NOT covered at all — that surface has no
  //    "address bar" node of the kind this scans for, and the foreground
  //    package is the social app, not a browser we watch.
  //  - There is an inherent RACE: the address bar updates as soon as
  //    navigation starts, but the network fetch/page paint happens in
  //    parallel — a fast/cached page can render before this service's
  //    Home-kick lands. This is a "kick out fast", not a "never see it" guarantee.
  //  - UPDATED 2026-09-13: on-device validation (Redmi, Chrome warmed up,
  //    positive blocks confirmed <20s before/after) measured the domain match
  //    itself as CORRECT (never a false negative on the blocked domain, never
  //    a false positive on a lookalike), but the TRIGGER as unreliable — only
  //    ~38% of tries that should have blocked actually did (5/13), with 1-3s
  //    latency even when it worked. Root cause found: the debounce below used
  //    to stamp its timestamp before knowing whether the tree walk had read
  //    anything useful, so a failed read (bar mid-transition) blinded the
  //    check for a full 300ms — long enough to miss the one moment the bar
  //    showed the final host, with no later content-changed event left in
  //    the burst to retry on. Fixed the same day (see lastWebsiteCheckAt):
  //    a failed read now retries after 60ms instead of 300ms. This should
  //    raise the hit rate materially, but it has NOT been re-validated on a
  //    real device as of this comment — do not read this as "now reliable".
  //    It also does not, and cannot, make the fundamental RACE above go away:
  //    a page that fully renders inside that 60ms window is still a miss.
  //  - UPDATED 2026-12-20 (code review; NOT yet re-validated on a device): two
  //    more causes of misses were found and fixed. (1) A look dropped by the
  //    debounce, or one that read nothing, was never retried unless ANOTHER
  //    event happened to arrive -- now each schedules a trailing look
  //    (scheduleWebsiteRecheck). (2) AppBlockWebsiteRules.extractHost stripped
  //    "userinfo" BEFORE cutting the path, so any URL with an '@' in its path or
  //    query ("medium.com/@user") lost its host and was never matched. Also:
  //    the address bar is now read from the event's own window when the active
  //    window is not the browser, and every browser with a known bar id is
  //    always in scope even if PackageManager's browser query comes back short.
  // See websites.tsx for the same disclosure surfaced to the guardian.

  /**
   * @param event the triggering event (null on a trailing re-check): used only
   *  as a fallback source of the window root when [rootInActiveWindow] is not
   *  the browser (an IME / popup / dialog holds the input focus).
   */
  private fun checkBlockedWebsite(
    packageName: String,
    event: AccessibilityEvent? = null,
    fromRecheck: Boolean = false,
  ): Boolean {
    val blocked = AppBlockPrefs.blockedWebsites(applicationContext)
    val adult = AppBlockPrefs.isBlockAdult(applicationContext)
    if (blocked.isEmpty() && !adult) return false
    val now = System.currentTimeMillis()
    // See the comment on lastWebsiteCheckAt above: only a check that actually
    // read a host last time pays the full debounce. A prior empty read gets
    // the short retry window instead. A look that is throttled is NOT dropped:
    // it schedules a trailing look for the moment the window ends.
    val debounceMs = if (lastWebsiteCheckReadHost) WEBSITE_CHECK_DEBOUNCE_MS else WEBSITE_CHECK_RETRY_MS
    val sinceLast = now - lastWebsiteCheckAt
    if (!fromRecheck && sinceLast < debounceMs) {
      scheduleWebsiteRecheck(packageName, debounceMs - sinceLast + 25L)
      return false
    }
    lastWebsiteCheckAt = now

    val root = websiteRoot(packageName, event)
    if (root == null) {
      websiteReadFailed(packageName, "no-root")
      return false
    }
    try {
      val barText = findAddressBarText(root, packageName)
      if (barText == null) {
        websiteReadFailed(packageName, "no-bar")
        return false
      }
      val host = AppBlockWebsiteRules.extractHost(barText)
      if (host == null && adult && AppBlockAdultFilter.isAdultSearch(barText)) {
        // Typed search words (Chrome shows the query in the bar): no host to
        // look up, but the search itself is explicit.
        lastWebsiteCheckReadHost = true
        websiteFailRetries = 0
        Log.i(LOG_TAG, "website BLOCK motivo=adulto-busca pkg=$packageName")
        showBlockedOverlay(packageName, website = true) { performGlobalAction(GLOBAL_ACTION_HOME) }
        return true
      }
      if (host == null) {
        // barText itself is NOT logged (personal data -- could be a real URL
        // typed/visited); length is a harmless shape signal for diagnosis --
        // e.g. 0 means an empty field, a small number is consistent with the
        // "Pesquisar ou digitar URL" placeholder, without revealing content.
        websiteReadFailed(packageName, "no-host barLen=${barText.length}")
        return false
      }
      lastWebsiteCheckReadHost = true
      websiteFailRetries = 0
      val motivo = when {
        blocked.isNotEmpty() && AppBlockWebsiteRules.isHostBlocked(host, blocked) -> "lista"
        adult && AppBlockAdultFilter.isAdultHost(applicationContext, host) -> "adulto-dominio"
        adult && AppBlockAdultFilter.isAdultSearch(barText) -> "adulto-busca"
        else -> null
      }
      val isBlocked = motivo != null
      // Never log `host` or `barText` -- the visited site is personal data.
      // matched=true/false (and the reason) is the diagnostic signal here.
      Log.d(
        LOG_TAG,
        "website read=ok matched=$isBlocked pkg=$packageName recheck=$fromRecheck" +
          (if (adult) " adulto=${if (AppBlockAdultFilter.isReady()) "pronto" else "carregando"}" else ""),
      )
      if (!isBlocked) return false
      Log.i(LOG_TAG, "website BLOCK motivo=$motivo pkg=$packageName")
      showBlockedOverlay(packageName, website = true) { performGlobalAction(GLOBAL_ACTION_HOME) }
      return true
    } finally {
      root.recycle()
    }
  }

  private fun websiteReadFailed(packageName: String, reason: String) {
    lastWebsiteCheckReadHost = false
    Log.d(LOG_TAG, "website read=fail reason=$reason pkg=$packageName retries=$websiteFailRetries")
    // The bar is probably mid-transition: look again shortly instead of waiting
    // for an event that may never come. Bounded, so an idle browser screen with
    // no address bar (tab switcher, a video in full screen) cannot loop.
    if (websiteFailRetries < WEBSITE_MAX_FAIL_RETRIES) {
      websiteFailRetries++
      scheduleWebsiteRecheck(packageName, 150L * websiteFailRetries)
    }
  }

  private fun scheduleWebsiteRecheck(packageName: String, delayMs: Long) {
    if (websiteRecheckPkg != null) return // one trailing look at a time
    websiteRecheckPkg = packageName
    mainHandler.postDelayed(websiteRecheck, delayMs)
  }

  /** Window root to read the address bar from: the active window when it IS
   *  the browser, else (an IME, popup or dialog took the input focus -- the
   *  old code read that window, found no bar and gave up) the root of the
   *  window the event came from. The caller recycles the result. */
  private fun websiteRoot(packageName: String, event: AccessibilityEvent?): AccessibilityNodeInfo? {
    val active = rootInActiveWindow
    if (active != null && active.packageName?.toString() == packageName) return active
    active?.recycle()
    val source = event?.source ?: return null
    return try {
      var top = source
      var guard = 0
      while (guard++ < 40) {
        val parent = top.parent ?: break
        if (top !== source) top.recycle()
        top = parent
      }
      if (top === source) source else { source.recycle(); top }
    } catch (e: Exception) {
      null
    }
  }

  /** Apps capable of opening a web link — i.e. installed browsers. Resolved
   *  via PackageManager (not a hardcoded package list) so an unmapped browser
   *  is still IN SCOPE for the fallback heuristic below, just not guaranteed
   *  to match by resource id. Cached like essentialAllow(). */
  private fun browserPackages(): Set<String> {
    val cachedBrowsers = browsers
    val nowMs = System.currentTimeMillis()
    if (cachedBrowsers != null && nowMs - browsersAt < PACKAGE_CACHE_TTL_MS) return cachedBrowsers
    val pm = applicationContext.packageManager
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
    val set = try {
      pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        .mapNotNull { it.activityInfo?.packageName }
        .toHashSet()
    } catch (e: Exception) {
      HashSet()
    }
    // A browser we know the address-bar id of is ALWAYS in scope, even if package
    // visibility or MATCH_DEFAULT_ONLY hid it from the query above: before this,
    // an empty/short query result silently disabled website blocking.
    set.addAll(KNOWN_ADDRESS_BAR_IDS.keys)
    browsers = set
    browsersAt = nowMs
    return set
  }

  /** Reads the current address-bar text for a known browser by its resource
   *  id (fast: an indexed lookup, not a tree walk), or falls back to a
   *  bounded heuristic scan for one this map doesn't cover. */
  private fun findAddressBarText(root: AccessibilityNodeInfo, packageName: String): String? {
    val knownId = KNOWN_ADDRESS_BAR_IDS[packageName]
    if (knownId != null) {
      val nodes = try {
        root.findAccessibilityNodeInfosByViewId("$packageName:id/$knownId")
      } catch (e: Exception) {
        null
      }
      try {
        val text = nodes?.firstOrNull()?.text?.toString()
        if (!text.isNullOrBlank()) return text
      } finally {
        nodes?.forEach { it.recycle() }
      }
    }
    return findUrlLikeNodeText(root)
  }

  /** Best-effort fallback for a browser not in KNOWN_ADDRESS_BAR_IDS: scans
   *  the visible tree for an editable node sitting in the top ~20% of the
   *  screen whose text is URL-shaped. Bounded by both depth and a total
   *  node-visit budget so a page's own (potentially huge, since
   *  canRetrieveWindowContent is now on) accessibility tree can't make this
   *  expensive — worst case ~400 cheap node visits, and it stops at the
   *  first match. */
  private fun findUrlLikeNodeText(root: AccessibilityNodeInfo): String? {
    val budget = intArrayOf(400)
    return scanForUrlNode(root, depth = 0, budget = budget)
  }

  private fun scanForUrlNode(node: AccessibilityNodeInfo, depth: Int, budget: IntArray): String? {
    if (depth > 12 || budget[0] <= 0) return null
    budget[0]--
    val className = node.className?.toString()
    if (node.isEditable || className == "android.widget.EditText") {
      val text = node.text?.toString()
      if (!text.isNullOrBlank()) {
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        val topBand = applicationContext.resources.displayMetrics.heightPixels / 5
        if (bounds.top in 0 until topBand && AppBlockWebsiteRules.extractHost(text) != null) return text
      }
    }
    for (i in 0 until node.childCount) {
      val child = node.getChild(i) ?: continue
      try {
        val found = scanForUrlNode(child, depth + 1, budget)
        if (found != null) return found
      } finally {
        child.recycle()
      }
      if (budget[0] <= 0) return null
    }
    return null
  }

  override fun onInterrupt() {}
}
