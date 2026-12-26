package expo.modules.appblock

import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.text.TextUtils
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import org.json.JSONArray
import org.json.JSONObject
import java.io.Serializable
import java.util.Calendar

class EnforcementStateRecord(
  @Field var enabled: Boolean = false,
  @Field var blockAll: Boolean = false,
  @Field var blockedPackages: List<String> = emptyList(),
  @Field var whitelistedPackages: List<String> = emptyList(),
  /** `[{"s":1320,"e":420,"d":127}]` sleep/block-all windows, evaluated natively
   *  so they still fire with the app closed. */
  @Field var hardBlockWindowsJson: String = "[]",
  /** `{"com.pkg": <epochMs>}` temporary allows + deadlines, expired natively. */
  @Field var tempAllowsJson: String = "{}",
  /** Epoch ms deadline of a timed remote pause, as a string ("0" = none —
   *  encoded as a string like the other JSON fields to sidestep any bridge
   *  precision concerns with a 13-digit epoch through a numeric Field).
   *  Evaluated natively (see AppBlockTimeRules.isPauseActive) so a closed
   *  child phone doesn't stay hard-blocked past the guardian's intended
   *  pause duration — see enforcementLogic.ts `pauseDeadlineMillis`. */
  @Field var pauseUntilMillis: String = "0",
  /** Domains to block inside a recognized mobile browser (address-bar text
   *  read via AccessibilityService — see AppBlockWebsiteRules.kt). Already
   *  normalized host strings from the server (see parentalService.ts
   *  normalizeDomain); this side just persists and matches them. */
  @Field var blockedWebsites: List<String> = emptyList(),
  /** `[{"s":1080,"e":1260,"d":127,"c":["Games","Video"]}]` category-block
   *  schedule windows ("bloquear jogos das 18h as 21h"), evaluated natively
   *  against the device clock together with `packageCategoriesJson` - see
   *  AppBlockTimeRules.categoryBlockedPackages. */
  @Field var categoryWindowsJson: String = "[]",
  /** `{"com.pkg": "Games"}` category of each rule, from the guardian's list. */
  @Field var packageCategoriesJson: String = "{}",
  /** "Bloquear conteudo adulto" switch -- see AppBlockAdultFilter. */
  @Field var blockAdultContent: Boolean = false,
  /** Daily / per-app / entertainment limits -- see AppBlockUsage.isOutOfTime. */
  @Field var usageLimitsJson: String = "{}",
) : Record, Serializable

/**
 * JS bridge for the on-device app-blocking enforcement. The JS layer (see
 * apps/mobile/src/features/parental/enforcement.ts) is the source of truth for
 * *what* to block — it evaluates the parental policy fetched from the API
 * against the device's own local clock (so sleep/schedule windows are correct
 * regardless of server timezone) and calls setEnforcementState() roughly once
 * a minute. This module just relays that decision into the SharedPreferences
 * cache the AccessibilityService reads.
 */
class AppBlockModule : Module() {
  /** Last application Context we managed to obtain — see context(). */
  @Volatile
  private var cachedContext: Context? = null

  override fun definition() = ModuleDefinition {
    Name("AppBlock")

    // Fired by the AccessibilityService's blocked-screen overlay after it
    // queues a request in prefs — tells JS "drain the queue now". JS also
    // drains on app open + on the ChildHome tick, so a missed poke is fine.
    Events("onAppBlockPoke")

    OnCreate {
      AppBlockEventBus.listener = {
        try {
          sendEvent("onAppBlockPoke", emptyMap<String, Any>())
        } catch (e: Exception) {
          // JS runtime not up — queue stays in prefs for the next drain
        }
      }
    }

    OnDestroy {
      AppBlockEventBus.listener = null
    }

    // Canal de log SINCRONO para o logcat. Mora neste modulo por pragmatismo:
    // ele ja existe, ja compila e ja e autolinkado -- criar um modulo nativo
    // novo as vesperas do lancamento custaria mais risco de build do que o
    // acoplamento de nome custa aqui. Nao tem nada a ver com bloqueio de apps.
    //
    // Por que precisa ser NATIVO e por que precisa ser `Function` (sincrono):
    // quando a tarefa headless roda com a Activity em pausa e a tarefa headless
    // do expo-task-manager nao chegou a iniciar, o JavaTimerManager suspende
    // TODOS os timers do JS -- promises e setTimeout param de progredir. Um
    // instrumento que dependa de `await` (como o nosso storage) para justamente
    // nessa hora, que e a hora que a gente precisa medir. `Function` e uma
    // chamada JSI direta: atravessa sem timer, sem bridge assincrona, sem fila.
    // Language chosen in the app, for the texts native code writes on its own.
    Function("setLanguage") { lang: String ->
      appContext.reactContext?.let { AppBlockPrefs.setLanguage(it, lang) }
      Unit
    }

    Function("nativeLog") { tag: String, message: String ->
      android.util.Log.i(tag, message)
    }

    // The pending overlay requests as a JSON array string
    // `[{"id":"...","at":<ms>,"type":"access","packageName":"...","label":"..."},{...,"type":"extra","minutes":30}]`.
    Function("pendingRequestsJson") {
      val context = appContext.reactContext ?: return@Function "[]"
      AppBlockPrefs.pendingRequests(context)
    }

    Function("ackPendingRequest") { id: String ->
      val context = appContext.reactContext ?: return@Function
      AppBlockPrefs.ackPendingRequest(context, id)
    }

    // Self-diagnostic of the last blocked-screen overlay attempt, as JSON
    // `{"result":"a11y-overlay|app-overlay|failed: ...","at":<epochMs>}` (empty
    // object if never shown). Lets the setup screen prove the panel rendered.
    Function("lastOverlayResultJson") {
      val context = appContext.reactContext ?: return@Function "{}"
      val result = AppBlockPrefs.lastOverlayResult(context) ?: return@Function "{}"
      JSONObject().put("result", result).put("at", AppBlockPrefs.lastOverlayResultAt(context)).toString()
    }

    // Three-state diagnosis of the enforcement service, as a string:
    //
    //   "running"             granted by the user AND actually bound/alive.
    //   "granted_not_running" granted, but the enforcer is NOT running — the
    //                         crashed-service case (see the note below). This
    //                         is the dangerous one: the OS settings toggle
    //                         still reads "on" while nothing is enforced.
    //   "not_granted"         the user never granted it (or turned it off).
    //   "unknown"             COULD NOT MEASURE. Not the same as "off".
    //
    // The fourth value is the point of this function (added 2026-09-11 after a
    // field report). Collapsing "I couldn't check" into "it's off" is the same
    // sin as collapsing it into "it's on", just pointed the other way: the
    // child's panel screamed "Acessibilidade desligada" and the guardian got a
    // "your shield is down" push while the service was demonstrably bound and
    // kicking Chrome to Home. A diagnosis that cries wolf is worth nothing the
    // day the wolf shows up.
    Function("accessibilityStatus") {
      accessibilityStatus()
    }

    // `isServiceGranted()` only reads Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES —
    // the OS list of services the USER granted. It stays true even after the
    // service PROCESS has crashed: Android's AccessibilityManagerService then
    // marks it "crashed" internally (`dumpsys accessibility` shows it under
    // "Crashed services", bound nowhere) and does NOT retry binding it on its
    // own — the settings list is untouched, so this would keep reporting
    // "protected" while onAccessibilityEvent never fires again and app-block
    // silently stops enforcing. Confirmed on-device (Redmi Note 10, Android 12,
    // 2026-09-11): the service crashed at some point before this session: the
    // only fix was `am force-stop` + re-adding it to the settings list — a
    // user-visible re-grant, not something this process can trigger itself.
    // `instance` (set in onServiceConnected, cleared in onDestroy) is the real
    // liveness signal: non-null only while a bound instance is actually
    // receiving events. Checking both means the child device's own heartbeat
    // (`hasAccessibility`, see childQueries.ts useHeartbeat) and the
    // ChildHome/ProtectionStatusCard UI stop claiming protection is active
    // when the enforcer is actually dead.
    //
    // Legacy boolean, kept so an older JS bundle keeps working. Prefer
    // `accessibilityStatus` above — this one still collapses "couldn't
    // measure" into `false`, which is exactly what the three-state version
    // exists to stop doing.
    Function("isAccessibilityServiceEnabled") {
      accessibilityStatus() == A11Y_RUNNING
    }

    Function("openAccessibilitySettings") {
      val context = appContext.reactContext ?: return@Function Unit
      try {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (e: Exception) {
        // OEM/ROM without the standard screen: a thrown ActivityNotFoundException
        // here would surface as a fatal JS error in a release build.
      }
    }

    Function("setEnforcementState") { state: EnforcementStateRecord ->
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockPrefs.write(
        context,
        state.enabled,
        state.blockAll,
        state.blockedPackages,
        state.whitelistedPackages,
        state.hardBlockWindowsJson,
        state.tempAllowsJson,
        state.pauseUntilMillis,
        state.blockedWebsites,
        state.categoryWindowsJson,
        state.packageCategoriesJson,
        state.blockAdultContent,
        state.usageLimitsJson,
      )
      if (state.enabled && state.blockAdultContent) AppBlockAdultFilter.preload(context)
      // Result, not intent: what was ACTUALLY persisted, as the native side will
      // read it. Native Log on purpose -- console.* vanishes in the headless
      // push task, and this is the line that proves the sync reached the device.
      val tempCount = try { JSONObject(state.tempAllowsJson).length() } catch (e: Exception) { -1 }
      android.util.Log.i(
        AppBlockAccessibilityService.PARENTAL_LOG,
        "setEnforcementState gravado enabled=${state.enabled} blockAll=${state.blockAll} " +
          "whitelist=${state.whitelistedPackages.size} blocked=${state.blockedPackages.size} " +
          "tempAllows=$tempCount sites=${state.blockedWebsites.size} adulto=${state.blockAdultContent} " +
          "catWindows=${try { JSONArray(state.categoryWindowsJson).length() } catch (e: Exception) { -1 }} " +
          "limites=${state.usageLimitsJson} " +
          "catBloqueadosAgora=${AppBlockTimeRules.categoryBlockedPackages(context).size} " +
          "overlay=${AppBlockOverlay.currentPackage() ?: "-"}",
      )
      // New rules may have just liberated the package whose "blocked" panel is
      // on screen (guardian's "liberar por 1h"): re-judge it NOW instead of
      // leaving it up until its 30s timer. Same predicate as the blocker, so a
      // package that is still blocked keeps its panel. No-op without a live
      // service instance (nothing is on screen then).
      try {
        AppBlockAccessibilityService.instance?.reevaluateOverlay("setEnforcementState")
      } catch (e: Exception) {
        android.util.Log.w(AppBlockAccessibilityService.PARENTAL_LOG, "reavaliacao do overlay falhou: " + e.javaClass.simpleName)
      }
      // The shield FGS tracks enforcement: alive while a policy is enabled,
      // gone the moment the guardian disables it. Keeps the process (and with
      // it the AccessibilityService toggle) alive under OEM task killers.
      if (state.enabled) {
        AppBlockShieldService.start(context)
        AppBlockWatchdog.schedule(context)
      } else {
        AppBlockShieldService.stop(context)
        // Don't cancel the shared watchdog if antifurto ("Modo Guarda") is
        // still armed on this same device — it depends on the same alarm to
        // survive an OEM task-kill. See setAntifurtoArmed below.
        if (!AppBlockPrefs.isAntifurtoArmed(context)) AppBlockWatchdog.cancel(context)
      }
    }

    // --- Antifurto ("Modo Guarda") native detection, Fase 2 ---
    // Fixes the 2026-09-13 field bug: the accelerometer detector used to live
    // ONLY in JS (useRushDetection.ts, expo-sensors), which — by the module's
    // own doc comment — never runs with the screen off or the app
    // backgrounded/closed. A phone in a pocket during an actual snatch is
    // EXACTLY that case, so the feature practically never fired for the one
    // scenario it exists for. AppBlockAntifurtoService now does the
    // detection natively (foreground service + SensorManager), independent
    // of the JS runtime; this just keeps its own armed/sound flags (see
    // AppBlockPrefs) — mirrored from the JS Zustand store — in sync, the same
    // pattern setEnforcementState uses for parental policy.
    Function("setAntifurtoArmed") { armed: Boolean ->
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockPrefs.setAntifurtoArmed(context, armed)
      if (armed) {
        AppBlockAntifurtoService.start(context)
        AppBlockWatchdog.schedule(context)
      } else {
        AppBlockAntifurtoService.stop(context)
        // Symmetric to setEnforcementState above: don't cancel the shared
        // watchdog if parental enforcement is still relying on it.
        if (!AppBlockPrefs.isEnabled(context)) AppBlockWatchdog.cancel(context)
      }
    }

    Function("isAntifurtoArmed") {
      val context = context() ?: return@Function false
      AppBlockPrefs.isAntifurtoArmed(context)
    }

    // Gates only the SIREN on a native-detected spike — the screen lock and
    // the SOS wake-up fire regardless (see sos.tsx: this toggle has always
    // been "Sirene do antifurto", never the whole feature).
    Function("setAntifurtoSoundEnabled") { enabled: Boolean ->
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockPrefs.setAntifurtoSoundEnabled(context, enabled)
    }

    // Credencial do SOS NATIVO do antifurto (ver AppBlockAntifurtoRemote): o
    // token so serve para disparar SOS desta conta e atualizar a posicao desse
    // SOS, expira em 30 dias, e fica nas prefs PRIVADAS do app. O JS emite o
    // token (POST /api/v1/sos/antifurto/token) e entrega aqui.
    Function("setAntifurtoRemote") { baseUrl: String, token: String, expiresAtMs: Double ->
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockPrefs.setAntifurtoRemote(context, baseUrl, token, expiresAtMs.toLong())
    }

    Function("clearAntifurtoRemote") {
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockPrefs.clearAntifurtoRemote(context)
    }

    // true so se ha credencial e ela ainda nao expirou (o JS usa para decidir
    // se precisa emitir um token novo).
    Function("hasAntifurtoRemote") {
      val context = context() ?: return@Function false
      val r = AppBlockPrefs.antifurtoRemote(context)
      r != null && r.expiresAtMs > System.currentTimeMillis()
    }

    // --- Zone alerts via the Geofencing API (see AppBlockGeofence.kt) ---
    // `planJson` = [{"id","lat","lng","radius","transition":"enter"|"exit"}], built
    // by geofencePlan.ts (two fences per zone). Empty array = remove everything.
    // Resolves with "registered:N" | "cleared" | "no-permission" | "unavailable:<code>".
    AsyncFunction("syncGeofences") { planJson: String, promise: Promise ->
      val context = context()
      if (context == null) {
        promise.resolve("unavailable:no-context")
      } else {
        AppBlockGeofence.sync(context, planJson, persist = true) { result -> promise.resolve(result) }
      }
    }

    // Scoped token the receiver reports with while the app is closed (see
    // AppBlockGeofence header + POST /api/v1/locations/geofence-token).
    Function("setGeofenceRemote") { baseUrl: String, token: String, expiresAtMs: Double ->
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockGeofence.setRemote(context, baseUrl, token, expiresAtMs.toLong())
    }

    Function("clearGeofenceRemote") {
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockGeofence.clearRemote(context)
    }

    // Epoch ms the stored token expires at (0 = none). JS renews it before it lapses.
    Function("geofenceRemoteExpiresAt") {
      val context = context() ?: return@Function 0.0
      AppBlockGeofence.remoteExpiresAt(context).toDouble()
    }

    // {"fences":N,"tokenExpiresAt":ms,"lastAt":ms,"lastResult":"..."} for QA/diagnostics.
    Function("geofenceStatus") {
      val context = context() ?: return@Function "{}"
      AppBlockGeofence.statusJson(context)
    }

    // --- Keep-alive / exact-alarm permission (watchdog resurrection) ---
    // Without this, AppBlockWatchdog's AlarmManager tick degrades to an
    // inexact alarm and its startForegroundService() call gets silently
    // denied by Android 12+'s background-FGS-start restriction — confirmed
    // on-device (Redmi Note 10, Android 12, 2026-09-11), see AppBlockWatchdog
    // for the full chain. Auto-granted on API 31-32 by the manifest
    // declaration alone (canScheduleExactAlarms() below is then always true,
    // requestScheduleExactAlarm() a no-op); API 33+ needs this explicit,
    // user-visible grant.

    Function("canScheduleExactAlarms") {
      val context = context() ?: return@Function false
      AppBlockWatchdog.canScheduleExactAlarms(context)
    }

    Function("requestScheduleExactAlarm") {
      val context = appContext.reactContext ?: return@Function Unit
      AppBlockWatchdog.requestScheduleExactAlarm(context)
    }

    // --- Keep-alive / OEM battery-killer hardening ---

    Function("isIgnoringBatteryOptimizations") {
      val context = context() ?: return@Function false
      val pm = context.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager ?: return@Function false
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    // Opens the system "let this app ignore battery optimizations?" dialog.
    // Allowed on Play for parental-control apps (core feature justification).
    Function("requestIgnoreBatteryOptimizations") {
      val context = appContext.reactContext ?: return@Function Unit
      try {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
          data = android.net.Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        // MIUI registra TRES telas para esta acao (powerkeeper, securitycenter e a
        // do AOSP) e o Android abre um seletor "Complete a acao usando" com nomes
        // que nao dizem nada -- e "Detalhes da bateria" nem concede a isencao.
        // Tenta a tela padrao do AOSP; se a OEM nao a tiver, a acao generica.
        // (Sem resolveActivity: depende de visibilidade de pacote no Android 11+.)
        try {
          context.startActivity(Intent(intent).setPackage("com.android.settings"))
        } catch (e: android.content.ActivityNotFoundException) {
          context.startActivity(intent)
        }
      } catch (e: Exception) {
        // Some OEMs hide this dialog — fall back to the battery settings list.
        try {
          val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(fallback)
        } catch (e2: Exception) {
          // give up silently — guidance card still points the user at Settings
        }
      }
    }

    // --- Uninstall protection (Device Admin) ---
    // While the admin is active Android refuses to uninstall the app, closing
    // the "long-press the icon → Desinstalar" hole on the child's device.

    Function("isDeviceAdminActive") {
      val context = context() ?: return@Function false
      AppBlockLock.isAdminActive(context)
    }

    // Opens the system's "activate device administrator?" screen, with our
    // honest explanation of what it's for.
    Function("requestDeviceAdmin") {
      openAddDeviceAdmin(R.string.app_block_admin_description)
    }

    // Same screen, but explained for the Modo Guarda on an ADULT device (D10):
    // the admin is asked ONLY so the screen can be locked on a snatch, and the
    // system dialog must say that -- not "uninstall protection for guardians".
    Function("requestDeviceAdminForAntifurto") {
      openAddDeviceAdmin(R.string.antifurto_admin_description)
    }

    // True once since the last check if the admin was deactivated (tamper).
    // Consumed by the heartbeat so the guardian gets told even though the app
    // was closed when it happened.
    Function("consumeAdminDisabledFlag") {
      val context = appContext.reactContext ?: return@Function false
      val flagged = AppBlockPrefs.adminDisabledFlag(context)
      if (flagged) AppBlockPrefs.setAdminDisabledFlag(context, false)
      flagged
    }

    // Overlay permission — the fallback path for the blocked-app panel when an
    // OEM suppresses the accessibility overlay (see AppBlockOverlay).
    Function("canDrawOverlays") {
      val context = context() ?: return@Function false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) Settings.canDrawOverlays(context) else true
    }

    Function("requestOverlayPermission") {
      val context = appContext.reactContext ?: return@Function Unit
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@Function Unit
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          android.net.Uri.parse("package:${context.packageName}"),
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        context.startActivity(intent)
      } catch (e: Exception) {
        try {
          val fallback = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(fallback)
        } catch (e2: Exception) {
          // give up silently
        }
      }
    }

    // --- Full-screen intent (Android 14+) ---
    // The SOS/antifurto wake-up and the last-resort blocked-app panel both ride
    // on a full-screen-intent notification. Android 14 REVOKES
    // USE_FULL_SCREEN_INTENT by default for apps Play does not classify as
    // call/alarm; without it the notification is a plain heads-up and the app is
    // never woken. Measured, not assumed: below API 34 it is always granted.
    // Added 2026-12-06 -- nothing in the JS diagnostics consumed it yet.
    Function("canUseFullScreenIntent") {
      val context = context() ?: return@Function true
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager
        ?: return@Function true
      if (Build.VERSION.SDK_INT >= 34) nm.canUseFullScreenIntent() else true
    }

    // Opens "Use full-screen notifications" for this app (API 34+ only).
    Function("requestFullScreenIntentPermission") {
      val context = appContext.reactContext ?: return@Function Unit
      if (Build.VERSION.SDK_INT >= 34) {
        try {
          val intent = Intent(
            Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
            android.net.Uri.parse("package:${context.packageName}"),
          ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
          context.startActivity(intent)
        } catch (e: Exception) {
          try {
            val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
              data = android.net.Uri.parse("package:${context.packageName}")
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
          } catch (e2: Exception) {
            // give up silently
          }
        }
      }
      Unit
    }

    // Does the device have a secure lock (PIN/pattern/password/biometric)? The
    // antifurto "lock the screen" is worthless on a phone with only swipe-to-
    // unlock: the thief just swipes. Lets the JS diagnostics say so honestly.
    Function("isDeviceSecure") {
      val context = context() ?: return@Function true
      val km = context.getSystemService(Context.KEYGUARD_SERVICE) as? android.app.KeyguardManager
        ?: return@Function true
      km.isDeviceSecure
    }

    // MIUI/HyperOS (Xiaomi/Redmi/POCO) need two extra manual switches to keep
    // background services alive: Autostart + unrestricted battery. Detection
    // lets the JS layer show the guidance card only where it applies.
    Function("isAggressiveOem") {
      val brand = (Build.BRAND ?: "").lowercase()
      val manufacturer = (Build.MANUFACTURER ?: "").lowercase()
      listOf("xiaomi", "redmi", "poco", "huawei", "honor", "oppo", "realme", "vivo", "oneplus")
        .any { brand.contains(it) || manufacturer.contains(it) }
    }

    // Autostart da MIUI/HyperOS: "allowed" | "denied" | "unknown".
    //
    // Medido em 2026-12-06 (Android 14, HyperOS 2.0): com o autostart
    // desligado o sistema RECUSA relancar o app para MY_PACKAGE_REPLACED
    // ("process is not permitted to auto start") -- e o mesmo vale para
    // BOOT_COMPLETED e para o alarme do watchdog. Depois de uma atualizacao
    // automatica da Play ou de um reboot, o Modo Guarda e o enforcement da
    // crianca ficavam MORTOS, com o toggle dizendo "armado".
    //
    // Nao ha API publica, mas a MIUI guarda isso como a AppOp 10008
    // (`appops get <pkg>` mostra "MIUIOP(10008): ignore"). Leitura por
    // reflexao de AppOpsManager.checkOpNoThrow(int, int, String); se o sistema
    // barrar a reflexao, "unknown" -- nunca chutar "allowed".
    Function("autostartState") {
      val context = appContext.reactContext ?: return@Function "unknown"
      val brand = ((Build.BRAND ?: "") + " " + (Build.MANUFACTURER ?: "")).lowercase()
      if (listOf("xiaomi", "redmi", "poco").none { brand.contains(it) }) return@Function "unknown"
      try {
        val ops = context.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
        val m = android.app.AppOpsManager::class.java.getMethod(
          "checkOpNoThrow",
          Int::class.javaPrimitiveType,
          Int::class.javaPrimitiveType,
          String::class.java,
        )
        val mode = m.invoke(ops, 10008, android.os.Process.myUid(), context.packageName) as Int
        val estado = if (mode == android.app.AppOpsManager.MODE_ALLOWED) "allowed" else "denied"
        android.util.Log.i("wardyou-oem", "autostart MIUI op10008 mode=$mode -> $estado")
        estado
      } catch (e: Exception) {
        android.util.Log.w("wardyou-oem", "autostart MIUI ilegivel: " + e.javaClass.simpleName)
        "unknown"
      }
    }

    // Best-effort jump straight to the OEM's autostart manager (MIUI Security
    // Center etc.); falls back to the app's own settings page.
    Function("openAutostartSettings") {
      val context = appContext.reactContext ?: return@Function Unit
      // Opens MIUI "Seguranca": trusted ~60s like openAppSettings.
      AppBlockAccessibilityService.trustAppInfoShortcut()
      val candidates = listOf(
        // MIUI / HyperOS
        Intent().setClassName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        // Huawei
        Intent().setClassName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
        // Oppo/Realme
        Intent().setClassName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        // Vivo
        Intent().setClassName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
      )
      for (intent in candidates) {
        try {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          return@Function Unit
        } catch (e: Exception) {
          // try the next OEM activity
        }
      }
      try {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = android.net.Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(fallback)
      } catch (e: Exception) {
        // ignore
      }
    }

    // Ajustes de LOCALIZACAO do sistema. Diferente da permissao do app: o
    // usuario pode ter concedido a permissao e ter o GPS desligado no aparelho,
    // e ai nada funciona sem que nada avise.
    Function("openLocationSettings") {
      val context = appContext.reactContext ?: return@Function Unit
      try {
        val intent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (e: Exception) {
        // ignore
      }
    }

    // App details page — where MIUI keeps "Exibir janelas pop-up em segundo
    // plano" (needed for the blocked screen) and battery saver per-app modes.
    // Hibernacao ("Pausar atividade do app se nao for usado", Android 11+).
    // Um app que fica meses sem ser ABERTO perde as permissoes e vai para o
    // estado "parado" -- e app parado NAO recebe FCM. Um responsavel que so abre
    // o WardYou quando algo acontece deixaria de receber SOS sem aviso.
    // `isAutoRevokeWhitelisted` = a pessoa desligou o "pausar" para este app.
    // O sistema tambem isenta sozinho quem tem acessibilidade ligada ou e
    // administrador do dispositivo (HibernationPolicy.ExemptServicesLiveData, igual
    // do Android 12 ao 16), e ai a chave fica CINZA: cobrar o item seria pedir algo
    // que a pessoa nao consegue fazer. Medido no Android 14 em 2026-12-21; isencao
    // de bateria NAO conta.
    // Abaixo do Android 11 nao ha hibernacao por app: conta como isento.
    Function("isExemptFromHibernation") {
      val context = context() ?: return@Function true
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return@Function true
      try {
        context.packageManager.isAutoRevokeWhitelisted ||
          AppBlockLock.isAdminActive(context) ||
          accessibilityStatus() == A11Y_RUNNING
      } catch (e: Exception) {
        true
      }
    }

    // Abre a tela de permissoes do app, onde fica o "Pausar atividade do app se
    // nao for usado". Sem a tela dedicada (OEM), cai nas Informacoes do app.
    Function("openHibernationSettings") {
      val context = appContext.reactContext ?: return@Function Unit
      val pkg = context.packageName
      // Pagina do proprio app: a guarda das Configuracoes confia ~60s (so a
      // tela; o dialogo de forcar parada/limpar dados continua barrado).
      AppBlockAccessibilityService.trustAppInfoShortcut()
      try {
        val intent = Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS, android.net.Uri.fromParts("package", pkg, null)).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (e: Exception) {
        try {
          context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:$pkg"))
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
          )
        } catch (_: Exception) {
          // ignore
        }
      }
    }

    Function("openAppSettings") {
      val context = appContext.reactContext ?: return@Function Unit
      // Atalho do proprio app para conceder permissao: a guarda das
      // Configuracoes deixa a pagina passar por ~60s (o dialogo de forcar
      // parada/limpar dados continua barrado). Ver AppBlockSettingsGuard.decide.
      AppBlockAccessibilityService.trustAppInfoShortcut()
      try {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
          data = android.net.Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (e: Exception) {
        // ignore
      }
    }

    // --- Antifurto (Modo Guarda) screen lock ---
    // Locks the device like the power button (unlock requires the owner's
    // biometrics/device PIN) via the AccessibilityService global action — no
    // Device Admin needed. Requires the WardYou accessibility service to be
    // enabled and Android 9+ (GLOBAL_ACTION_LOCK_SCREEN is API 28).

    // Antifurto trigger nonce (E16): the JS route behind the deep link
    // wardyou://antifurto-triggered calls this with the `n` parameter the
    // NATIVE detector put in the link. True only for the token the detector
    // minted (random, <=10 min old, single use -- see AppBlockPrefs).
    Function("consumeAntifurtoNonce") { nonce: String? ->
      val context = context() ?: return@Function false
      AppBlockPrefs.consumeAntifurtoNonce(context, nonce)
    }

    // JS tells native that this member is sharing location, so the child's
    // persistent notification lists "localizacao" among the active controls
    // (ECA Digital art. 17). Re-posts the shield notification when it changes.
    Function("setLocationControlActive") { active: Boolean ->
      val context = appContext.reactContext ?: return@Function Unit
      val changed = AppBlockPrefs.isLocationControlActive(context) != active
      AppBlockPrefs.setLocationControlActive(context, active)
      if (changed && AppBlockPrefs.isEnabled(context)) AppBlockShieldService.start(context)
    }

    // Lock capability, by the D10 rule: Device Admin (force-lock) is THE path;
    // the accessibility global action only counts when the service is already
    // bound (a child device -- never requested for the Modo Guarda).
    Function("canLockScreen") {
      val context = appContext.reactContext
      // Either path works: the a11y global action (API 28+) or, now that we
      // register a device admin with force-lock, DevicePolicyManager.lockNow().
      (Build.VERSION.SDK_INT >= 28 && AppBlockAccessibilityService.instance != null) ||
        (context != null && AppBlockLock.isAdminActive(context))
    }

    // Delegates to AppBlockLock (see that file) — extracted 2026-09-13 so the
    // native antifurto detector (AppBlockAntifurtoService) can lock the
    // screen the exact same way without needing the JS bridge alive.
    Function("lockScreen") {
      val context = appContext.reactContext ?: return@Function false
      AppBlockLock.lockNow(context)
    }

    // --- Antifurto siren (STREAM_ALARM, fully native) ---
    // See AppBlockSirenPlayer.kt for why this replaced the JS/expo-audio
    // siren (2026-09-12 field report: intermittent no-sound + no defense
    // against the volume-down button).
    //
    // `startSiren` is synchronous (like nativeLog above): it does not return
    // until MediaPlayer.prepare()+start() have actually completed, so the
    // caller (AntifurtoAlarmOverlay.tsx) can safely schedule the screen lock
    // only AFTER seeing `true` — no more racing an unawaited async call.
    Function("startSiren") {
      val context = context() ?: return@Function false
      AppBlockSirenService.start(context)
      AppBlockSirenPlayer.start(context)
    }

    // Variante com a janela de arrependimento do antifurto. O foreground
    // service sobe JA (mantem o processo vivo e o alarme fora do alcance do
    // ladrao, que nesse momento esta com a tela trancada), mas o audio so
    // comeca depois de `delayMs`. O atraso mora no nativo de proposito:
    // a tela e trancada imediatamente, o que manda a Activity para segundo
    // plano, e o Android pode pausar os timers do JS -- uma contagem escrita
    // em JS poderia CONGELAR e a sirene nunca tocar. Ver AppBlockSirenPlayer.
    // Retorna true = ARMADA (ou ja tocando), nao "audivel agora".
    Function("startSirenDelayed") { delayMs: Int ->
      val context = context() ?: return@Function false
      AppBlockSirenService.start(context)
      AppBlockSirenPlayer.startDelayed(context, delayMs.toLong())
    }

    Function("stopSiren") {
      val context = appContext.reactContext
      AppBlockSirenPlayer.stop(context)
      if (context != null) {
        AppBlockSirenService.stop(context)
        AppBlockAntifurtoService.clearTriggerNotification(context)
      }
    }

    // Botao "Testar sirene": mesmo audio e mesmo STREAM_ALARM do disparo real,
    // em volume reduzido e com fim automatico. Ver AppBlockSirenPlayer.startTest.
    Function("testSiren") { durationMs: Int, volumeFraction: Double ->
      val context = context() ?: return@Function "failed"
      AppBlockSirenPlayer.startTest(context, durationMs.toLong(), volumeFraction.toFloat())
    }

    // Offline release code (see src/features/parental/offlineCode.ts): the JS
    // side checked the code; this only stores the deadline and drops a panel
    // that is no longer justified. 0 clears it.
    Function("setOfflineReleaseUntil") { untilMillis: Double ->
      val context = context() ?: return@Function false
      AppBlockPrefs.setOfflineReleaseUntil(context, untilMillis.toLong())
      android.util.Log.i(
        AppBlockAccessibilityService.PARENTAL_LOG,
        "liberacao offline gravada ate=${untilMillis.toLong()} ativa=${AppBlockTimeRules.isOfflineReleaseActive(context)}",
      )
      try {
        AppBlockAccessibilityService.instance?.reevaluateOverlay("liberacaoOffline")
      } catch (e: Exception) {
        android.util.Log.w(AppBlockAccessibilityService.PARENTAL_LOG, "reavaliacao do overlay falhou: " + e.javaClass.simpleName)
      }
      true
    }

    Function("getOfflineReleaseUntil") {
      val context = context() ?: return@Function 0.0
      AppBlockPrefs.offlineReleaseUntilMillis(context).toDouble()
    }

    Function("isSirenPlaying") {
      AppBlockSirenPlayer.isPlaying()
    }

    // "Sinal Alto" (responsavel toca este aparelho). Sincrono como startSiren: o
    // retorno ("playing" | "silenced" | "busy" | "failed") e o resultado do SOM,
    // que o JS confirma ao servidor. Ver AppBlockRing.kt.
    Function("startRing") { ringId: String, title: String, body: String, stopLabel: String, deepLink: String, durationMs: Int ->
      val context = context() ?: return@Function "failed"
      AppBlockRing.start(context, ringId, title, body, stopLabel, deepLink, durationMs.toLong())
    }

    Function("stopRing") {
      val context = context() ?: return@Function false
      AppBlockRing.stop(context, "botao Estou bem (app)")
    }

    Function("isRinging") {
      AppBlockRing.isRinging()
    }

    // --- UsageStats (real screen-time tracking) ---

    Function("hasUsageAccess") {
      hasUsageAccess()
    }

    Function("openUsageAccessSettings") {
      val context = appContext.reactContext ?: return@Function Unit
      try {
        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      } catch (e: Exception) {
        // Same as openAccessibilitySettings: never let a missing OEM screen
        // become a JS exception.
      }
    }

    // Per-package foreground minutes since local midnight, as a JSON string
    // `[{"packageName":"...","minutes":N}]`. JSON keeps the bridge simple. The
    // JS layer reports this to POST /usage-summary so the server's daily limit
    // actually enforces (remaining=0 → blockAll).
    Function("getUsageTodayJson") {
      getUsageTodayJson()
    }

    // Same shape for a past local day (1 = yesterday), or "" when it could not be
    // measured. Lets the late-night usage after the last report reach the server.
    Function("getUsageOnDayJson") { daysAgo: Int ->
      val context = appContext.reactContext ?: return@Function ""
      AppBlockUsage.minutesOn(context, daysAgo.coerceIn(0, 6))?.let { usageJson(context, it) } ?: ""
    }

    // Launchable apps installed on this device, as JSON
    // `[{"packageName":"...","label":"..."}]`. Reported to the backend so the
    // guardian sees the child's real apps (exact package names) and allows/
    // time-limits each one (firewall/allowlist model).
    Function("getInstalledAppsJson") {
      getInstalledAppsJson()
    }
  }

  // Single source of truth for "package -> friendly name", shared by the
  // installed-apps list AND the usage-stats report below. Two independent
  // resolvers (one per collector) is exactly how "com.miui.home" ends up on
  // the guardian's screen instead of "Launcher" — this app had that bug for
  // usage (see getUsageTodayJson) while the installed-apps path already
  // worked. Never returns the raw package: last-resort is a humanized guess.
  private fun resolveLabel(pm: android.content.pm.PackageManager, pkg: String): String {
    val label = try {
      val appInfo = pm.getApplicationInfo(pkg, 0)
      pm.getApplicationLabel(appInfo)?.toString()
    } catch (e: Exception) {
      null
    }
    return if (!label.isNullOrBlank()) label else humanizePackageName(pkg)
  }

  // Last-resort fallback when PackageManager has no label for the package
  // (uninstalled since, restricted profile, OEM quirk). "com.google.foo_bar"
  // -> "Foo bar" — never as good as the real label, but never the raw
  // dotted package id either.
  private fun humanizePackageName(pkg: String): String {
    val last = pkg.substringAfterLast('.').ifBlank { pkg }
    val spaced = last.replace('_', ' ').replace('-', ' ').trim()
    if (spaced.isEmpty()) return pkg
    return spaced.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
  }

  private fun getInstalledAppsJson(): String {
    val context = appContext.reactContext ?: return "[]"
    val pm = context.packageManager
    val seen = HashSet<String>()
    val arr = JSONArray()

    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val activities = try {
      pm.queryIntentActivities(intent, 0)
    } catch (e: Exception) {
      emptyList()
    }
    val tools = AppBlockCategories.toolPackages(context)
    for (ri in activities) {
      val pkg = ri.activityInfo?.packageName ?: continue
      if (pkg == context.packageName) continue
      if (!seen.add(pkg)) continue
      arr.put(
        JSONObject().put("packageName", pkg).put("label", resolveLabel(pm, pkg))
          .put("category", AppBlockCategories.categoryFor(pkg, ri.activityInfo?.applicationInfo, tools)),
      )
    }

    // Keyboards (IMEs) are deliberately NOT reported as apps any more: they are
    // system, always allowed by the shield (AppBlockCategories.keyboardPackages)
    // and not counted as screen time. Listing Gboard as something the guardian
    // could "block" is what made the firewall kick the child out of every text
    // field (2026-12-20).

    return arr.toString()
  }

  private fun hasUsageAccess(): Boolean {
    val context = context() ?: return false
    return AppBlockControls.hasUsageAccess(context)
  }

  private fun usageJson(context: Context, minutes: Map<String, Int>): String {
    val pm = context.packageManager
    val arr = JSONArray()
    for ((pkg, min) in minutes) {
      arr.put(JSONObject().put("packageName", pkg).put("minutes", min).put("label", resolveLabel(pm, pkg)))
    }
    return arr.toString()
  }

  private fun getUsageTodayJson(): String {
    val context = appContext.reactContext ?: return "[]"
    if (!hasUsageAccess()) return "[]"
    // Event log first: it counts the session still open. The aggregated stats below
    // are only the fallback for a device that does not serve events.
    AppBlockUsage.minutesOn(context, 0)?.let { return usageJson(context, it) }
    val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return "[]"
    val cal = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }
    val start = cal.timeInMillis
    val end = System.currentTimeMillis()
    // A revoked-in-the-meantime grant or an OEM quirk throws SecurityException /
    // RuntimeException here; this runs on the JS thread every minute, so an
    // escape would be a fatal JS error. No data is better than a crash.
    val stats = try {
      usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end)
    } catch (e: Exception) {
      null
    }
    if (stats == null) return "[]"
    val totals = HashMap<String, Long>()
    for (s in stats) {
      if (s.totalTimeInForeground > 0) {
        totals[s.packageName] = (totals[s.packageName] ?: 0L) + s.totalTimeInForeground
      }
    }
    val pm = context.packageManager
    val arr = JSONArray()
    // Launcher / WardYou / systemui / Settings are not screen time (see
    // AppBlockCategories.uncountedPackages): the blocker parks the child on Home,
    // and that idle time used to eat the daily limit.
    val uncounted = AppBlockCategories.uncountedPackages(context)
    for ((pkg, ms) in totals) {
      if (uncounted.contains(pkg)) continue
      val minutes = (ms / 60000L).toInt()
      if (minutes > 0) {
        // Resolve the friendly name HERE, same as getInstalledAppsJson (see
        // resolveLabel) — this used to be the one collector that skipped it,
        // so the server stored the raw package as AppDisplayName forever
        // (saveUsageSummary only falls back to the package when the client
        // sends nothing at all).
        arr.put(JSONObject().put("packageName", pkg).put("minutes", minutes).put("label", resolveLabel(pm, pkg)))
      }
    }
    return arr.toString()
  }

  /**
   * Three-state (plus "unknown") diagnosis — see the `accessibilityStatus`
   * Function above for what each value means and why the fourth exists.
   *
   * Order of evidence, strongest first:
   *  1. No Context at all → "unknown". NEVER "not_granted": `reactContext` is
   *     a WeakReference and can legitimately be null, and answering "the
   *     protection is off" to "I have no way to look" is a lie that costs the
   *     user their trust in every future warning.
   *  2. Not in Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES → "not_granted".
   *     High confidence and actionable: the user has to turn it on.
   *  3. Granted: ask the SYSTEM whether the service is actually bound
   *     (AccessibilityManager.getEnabledAccessibilityServiceList reads
   *     AccessibilityManagerService's `mBoundServices` — the very same list
   *     `dumpsys accessibility` prints as "Bound services:"). This is the
   *     authoritative liveness signal: it is false for a crashed service (the
   *     bug commit a15bfe4 fixed) and true for a live one, and unlike our own
   *     `instance` static it does not depend on a lifecycle callback having
   *     fired in THIS process.
   *  4. Our own `instance` is kept only as a positive corroborator (and as the
   *     fallback when the system list can't be read) — never as the sole
   *     reason to declare the enforcer dead. That inversion is what made a
   *     working service report "Acessibilidade desligada" on 2026-09-11.
   */
  private fun accessibilityStatus(): String {
    val context = context() ?: run {
      android.util.Log.i(A11Y_LOG, "status=unknown motivo=sem-context")
      return A11Y_UNKNOWN
    }
    return accessibilityStatus(context)
  }

  /**
   * Application Context for the read-only permission probes.
   *
   * `appContext.reactContext` is a WeakReference and is legitimately null
   * outside an active React instance (teardown, reload, background). Every
   * probe in this module used to spell that `?: return false` — turning "I
   * could not measure" into a confident "this protection is OFF", which is
   * how a healthy device ends up with a panel full of red. Caching the last
   * good application Context makes the probes answer from a real measurement
   * whenever one has ever been possible in this process.
   */
  private fun context(): Context? {
    val live = appContext.reactContext?.applicationContext
    if (live != null) cachedContext = live
    return live ?: cachedContext
  }

  companion object {
    /** Tag do logcat para o diagnostico de acessibilidade: `-s wardyou-a11y`. */
    const val A11Y_LOG = "wardyou-a11y"
    const val A11Y_RUNNING = "running"
    const val A11Y_GRANTED_NOT_RUNNING = "granted_not_running"
    const val A11Y_NOT_GRANTED = "not_granted"
    const val A11Y_UNKNOWN = "unknown"

    /** Same measurement, callable without a JS runtime: the shield's fixed
     *  notification asks it too (it used to claim "active" with a dead service). */
    fun accessibilityStatus(context: Context): String {
      val liveInstance = AppBlockAccessibilityService.instance != null
      val granted = isServiceGranted(context)
      val bound = isServiceBound(context)
      val status = if (!granted) {
        // The one case where a live instance overrules the settings list: we are
        // demonstrably running, so the read must be the stale/unreadable side.
        if (liveInstance) A11Y_RUNNING else A11Y_NOT_GRANTED
      } else {
        when (bound) {
          true -> A11Y_RUNNING
          false -> if (liveInstance) A11Y_RUNNING else A11Y_GRANTED_NOT_RUNNING
          // System list unreadable: a null `instance` proves nothing here.
          null -> if (liveInstance) A11Y_RUNNING else A11Y_UNKNOWN
        }
      }
      // Os tres sinais crus, no instante da medicao, no logcat.
      //
      // Existe por causa de 2026-09-12: o painel mostrou "granted_not_running"
      // enquanto o shell dizia que a lista de servicos estava VAZIA. Levou uma
      // rodada inteira de leitura de codigo para mostrar que aquele estado era
      // inalcancavel com a lista vazia -- ou seja, que o problema era a tela
      // exibindo uma medicao velha, nao o nativo medindo errado. Com esta linha,
      // a mesma pergunta se responde comparando dois timestamps no logcat.
      //
      // `Log` nativo de proposito: e a medicao do nativo que esta sendo posta em
      // duvida, entao ela precisa aparecer sem depender da camada JS que a
      // consome -- que foi exatamente a camada que mentiu.
      android.util.Log.i(
        A11Y_LOG,
        "status=$status granted=$granted bound=$bound instance=$liveInstance",
      )
      return status
    }

    /** Did the USER grant the service in Android's accessibility settings?
     *  Stays true after the service process crashes — see isServiceBound(). */
    private fun isServiceGranted(context: Context): Boolean {
      val expected = android.content.ComponentName(context, AppBlockAccessibilityService::class.java)
      val enabledServices = Settings.Secure.getString(
        context.contentResolver,
        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
      ) ?: return false
      val splitter = TextUtils.SimpleStringSplitter(':')
      splitter.setString(enabledServices)
      while (splitter.hasNext()) {
        val entry = splitter.next().trim()
        if (entry.isEmpty()) continue
        // Compare as components, not as raw strings: OEM builds have been seen
        // storing the short form ("pkg/.Class") and stray whitespace, either of
        // which defeats a plain equals() and would read as "user turned it off".
        val component = android.content.ComponentName.unflattenFromString(entry) ?: continue
        if (component.packageName.equals(expected.packageName, ignoreCase = true) &&
          component.className.equals(expected.className, ignoreCase = true)
        ) {
          return true
        }
      }
      return false
    }

    /** Is the service actually BOUND and running, per the system? `null` when
     *  the system list could not be read — which is not the same as `false`. */
    private fun isServiceBound(context: Context): Boolean? {
      return try {
        val manager = context.getSystemService(Context.ACCESSIBILITY_SERVICE)
          as? android.view.accessibility.AccessibilityManager ?: return null
        val running = manager.getEnabledAccessibilityServiceList(
          android.accessibilityservice.AccessibilityServiceInfo.FEEDBACK_ALL_MASK,
        ) ?: return null
        val expected = android.content.ComponentName(context, AppBlockAccessibilityService::class.java)
        running.any { info ->
          val serviceInfo = info.resolveInfo?.serviceInfo
          if (serviceInfo != null &&
            serviceInfo.packageName == expected.packageName &&
            serviceInfo.name == expected.className
          ) {
            return@any true
          }
          val component = info.id?.let { android.content.ComponentName.unflattenFromString(it) }
          component != null &&
            component.packageName.equals(expected.packageName, ignoreCase = true) &&
            component.className.equals(expected.className, ignoreCase = true)
        }
      } catch (e: Exception) {
        null
      }
    }
  }

  /**
   * Abre a tela do sistema "Ativar app de administrador do dispositivo".
   *
   * FIXED 2026-12-06 (visto no aparelho, Android 14/MIUI): a tela abria e
   * FECHAVA SOZINHA em menos de 1s. Logcat: `DeviceAdminAdd: Cannot start
   * ADD_DEVICE_ADMIN as a new task`. O Settings do AOSP recusa (finish()) esse
   * intent quando ele chega com FLAG_ACTIVITY_NEW_TASK -- e as duas funcoes
   * abriam pelo contexto da aplicacao, que OBRIGA o NEW_TASK. Resultado: o
   * Device Admin nunca podia ser ativado, e sem ele o Modo Guarda nao trava a
   * tela num furto (D10) nem o controle parental protege contra desinstalacao.
   *
   * Correcao: abrir a partir da Activity atual, sem NEW_TASK. So cai no
   * contexto da aplicacao se nao houver Activity (caso em que o sistema vai
   * recusar de novo -- e o log diz isso, em vez de engolir).
   */
  private fun openAddDeviceAdmin(explanationRes: Int) {
    val context = appContext.reactContext ?: return
    val intent = Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
      putExtra(
        android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN,
        android.content.ComponentName(context, AppBlockDeviceAdminReceiver::class.java),
      )
      putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION, AppBlockLang.text(context, explanationRes))
    }
    val activity = appContext.currentActivity
    try {
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        android.util.Log.w("wardyou-admin", "sem Activity atual: ADD_DEVICE_ADMIN vai como NEW_TASK e o sistema pode recusar")
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
      }
    } catch (e: Exception) {
      android.util.Log.w("wardyou-admin", "ADD_DEVICE_ADMIN falhou: " + e.javaClass.simpleName)
    }
  }
}
