package expo.modules.appblock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.Process
import android.os.SystemClock
import android.util.Log

/**
 * "Escudo" foreground service: a lightweight always-on FGS whose only job is
 * to keep the WardYou process at foreground priority while parental enforcement
 * is enabled, so aggressive OEM task killers (MIUI/EMUI/ColorOS…) don't kill
 * the process and silently flip the AccessibilityService toggle off. It does
 * no work of its own — the AccessibilityService enforces; this keeps it alive.
 * START_STICKY: if the OS still kills us, it restarts the service.
 *
 * Runs in the app's DEFAULT process (no android:process — see the manifest
 * comment on this <service>, fixed 2026-09-11): that is the process
 * AppBlockAccessibilityService actually lives in, so this is the process that
 * must survive for enforcement to keep working. A prior version ran this in a
 * separate `:shield` process, which stayed alive after a recents swipe while
 * the process that mattered died anyway — foreground-priority protection
 * applied to the wrong target is no protection.
 */
class AppBlockShieldService : Service() {
  companion object {
    private const val CHANNEL_ID = "wardyou_protection"
    private const val NOTIFICATION_ID = 4211
    private const val LOG_TAG = "wardyou-shield"
    /** Enforcement state passed IN rather than read from AppBlockPrefs here,
     *  so a start() call never race-reads a write that's still in flight from
     *  AppBlockModule.setEnforcementState — the caller always has the freshest
     *  value at hand. (Historically this also sidestepped a cross-process
     *  staleness concern from when this service ran in a separate `:shield`
     *  process; that process split is gone, but passing the value explicitly
     *  is still the simpler, race-free option.) */
    const val EXTRA_ENABLED = "enabled"
    /** Self-heartbeat: while this process is alive it re-arms the watchdog on
     *  its own, so protection doesn't depend on alarms surviving an OEM. */
    private const val HEARTBEAT_MS = 5 * 60 * 1000L
    /** After a (re)start the system takes a moment to bind the accessibility
     *  service; only past this is "not running" a fact and not a race. */
    private const val A11Y_BIND_GRACE_MS = 60 * 1000L

    fun start(context: Context, enabled: Boolean = true) {
      val intent = Intent(context, AppBlockShieldService::class.java)
        .putExtra(EXTRA_ENABLED, enabled)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
        else context.startService(intent)
      } catch (e: Exception) {
        // Background-start restriction — the AccessibilityService still works;
        // the shield just won't add priority until the next app open.
      }
    }

    fun stop(context: Context) {
      try {
        context.stopService(Intent(context, AppBlockShieldService::class.java))
      } catch (e: Exception) {
        // ignore
      }
    }
  }

  /** Last known enforcement flag (from the start intent — see EXTRA_ENABLED). */
  private var enforcementEnabled = true
  private val heartbeatHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private val heartbeat = object : Runnable {
    override fun run() {
      // Alive-process self-check: re-arm the alarm and keep going. Costs one
      // trivial call every 5 min and needs no OEM permission to work.
      if (enforcementEnabled) AppBlockWatchdog.schedule(applicationContext)
      refreshNotification()
      heartbeatHandler.postDelayed(this, HEARTBEAT_MS)
    }
  }
  private val recheck = Runnable { refreshNotification() }

  /** Rewrite the fixed notice from the state measured NOW. */
  private fun refreshNotification() {
    try {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
        .notify(NOTIFICATION_ID, buildNotification())
    } catch (e: Exception) {
      Log.w(LOG_TAG, "aviso fixo nao atualizado: " + e.javaClass.simpleName)
    }
  }

  /**
   * Is app/site blocking configured but NOT being enforced? True only when it
   * was measured: "unknown" and the bind grace period are not "stopped".
   */
  private fun isEnforcerDown(): Boolean {
    if (!AppBlockPrefs.isEnabled(this)) return false
    val uptime = SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()
    val status = AppBlockModule.accessibilityStatus(this)
    val down = status == AppBlockModule.A11Y_NOT_GRANTED || status == AppBlockModule.A11Y_GRANTED_NOT_RUNNING
    if (down && uptime < A11Y_BIND_GRACE_MS) {
      heartbeatHandler.removeCallbacks(recheck)
      heartbeatHandler.postDelayed(recheck, A11Y_BIND_GRACE_MS - uptime + 1_000L)
      return false
    }
    return down
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    heartbeatHandler.postDelayed(heartbeat, HEARTBEAT_MS)
  }

  override fun onDestroy() {
    heartbeatHandler.removeCallbacks(heartbeat)
    heartbeatHandler.removeCallbacks(recheck)
    super.onDestroy()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // START_STICKY restarts deliver a null intent — keep the previous value.
    if (intent != null && intent.hasExtra(EXTRA_ENABLED)) {
      enforcementEnabled = intent.getBooleanExtra(EXTRA_ENABLED, true)
    }
    try {
      startForeground(NOTIFICATION_ID, buildNotification())
    } catch (e: Exception) {
      // Android 12+: ForegroundServiceStartNotAllowedException (e.g. a START_STICKY
      // restart delivered while the app is in the background and not exempt) and
      // SecurityException both land here. Uncaught, this takes down the WHOLE
      // process -- which also hosts AppBlockAccessibilityService, and a crashed
      // accessibility service is not re-bound by the system on its own (see
      // AppBlockBootReceiver doc). Bail out of this service instead; the
      // accessibility self-heal (<=1/min) and the watchdog tick try again.
      Log.w(LOG_TAG, "startForeground falhou: " + e.javaClass.simpleName + " -- encerrando o escudo")
      stopSelf()
      return START_NOT_STICKY
    }
    // Keep the system-side watchdog armed: if this process is killed anyway,
    // the alarm fires and brings the shield (and the process) back.
    AppBlockWatchdog.schedule(applicationContext)
    return START_STICKY
  }

  /**
   * The guardian (or child) swiped WardYou out of recents ("fechar todos").
   * `stopWithTask="false"` on this service means the OS does not stop it (and
   * therefore does not kill this process) just because the task went away —
   * the same mechanism a music player's playback FGS relies on. Re-assert
   * anyway: some OEMs (confirmed: MIUI's "SwipeUpClean"/"OneKeyClean") kill
   * the whole app package outright regardless of stopWithTask/FGS status, in
   * which case this never runs and the watchdog alarm is the only way back —
   * see AppBlockWatchdog. There is no way to prevent that OEM-level kill from
   * app code; the mitigation is user-side (MIUI: long-press the app's card in
   * Recents → lock icon, or Security app → Speed Booster → App Lock).
   */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (enforcementEnabled) {
      AppBlockWatchdog.schedule(applicationContext)
      start(applicationContext, true)
    }
    super.onTaskRemoved(rootIntent)
  }

  private fun buildNotification(): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        AppBlockLang.text(this, R.string.app_block_shield_channel),
        // MIN importance: silent, no status-bar icon clutter on most OEMs —
        // the point is the FGS priority, not user attention.
        NotificationManager.IMPORTANCE_MIN,
      ).apply { setShowBadge(false) }
      nm.createNotificationChannel(channel)
    }

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    } else null

    // Reuse the app's push notification icon (expo-notifications generates
    // `notification_icon`); fall back to the launcher icon resource.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
      .takeIf { it != 0 }
      ?: resources.getIdentifier("ic_launcher", "mipmap", packageName)

    val builder = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    // ECA Digital art. 17 / Play monitoring-app policy: the persistent notice on
    // the child's device says WHICH controls are active, not just "protected".
    // Built from the real native state (AppBlockControls); if nothing can be
    // listed the generic honest text is used instead.
    // With the accessibility service dead nothing blocks apps or sites, so the
    // notice must not list them nor say "active" (Redmi, 2026-12-23..26: it said
    // "Protecao ativa" for three days with the enforcer stopped).
    val down = isEnforcerDown()
    val controls = AppBlockControls.activeLabelIds(this, enforcerRunning = !down)
      .map { AppBlockLang.text(this, it) }
    val controlsText = if (controls.isEmpty()) null
      else AppBlockLang.text(this, R.string.app_block_shield_body_controls, controls.joinToString(", "))
    val bodyText = if (down) {
      listOfNotNull(AppBlockLang.text(this, R.string.app_block_shield_down_body), controlsText).joinToString(" ")
    } else {
      controlsText ?: AppBlockLang.text(this, R.string.app_block_shield_body)
    }
    val titleId = if (down) R.string.app_block_shield_down_title else R.string.app_block_shield_title
    Log.i(LOG_TAG, "aviso fixo: " + if (down) "protecao PARADA" else "protecao ativa")
    return builder
      .setContentTitle(AppBlockLang.text(this, titleId))
      .setContentText(bodyText)
      .setStyle(Notification.BigTextStyle().bigText(bodyText))
      .setSmallIcon(icon)
      .setOngoing(true)
      .apply { if (contentIntent != null) setContentIntent(contentIntent) }
      .build()
  }
}
