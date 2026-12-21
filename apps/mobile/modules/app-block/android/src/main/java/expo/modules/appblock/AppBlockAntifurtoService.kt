package expo.modules.appblock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import kotlin.math.sqrt

/**
 * Antifurto ("Modo Guarda") Fase 2 — the NATIVE snatch/rush detector.
 *
 * Field bug fixed 2026-09-13: detection used to live only in
 * useRushDetection.ts (expo-sensors), whose own doc comment admitted
 * "Foreground-only — doesn't run with the screen off or the app
 * backgrounded". In an actual theft the phone is in a pocket, screen off —
 * i.e. the ONE situation this feature exists for was almost exactly the one
 * it could never detect. This service moves detection to a foreground
 * service + SensorManager registration, which keeps running with the screen
 * off and the app swiped away, same as AppBlockShieldService/
 * AppBlockSirenService already do for their own jobs.
 *
 * WHY NOT reuse AppBlockShieldService: that one exists for PARENTAL
 * enforcement and only ever runs on a child device with an active blocking
 * policy. Antifurto must work on an ADULT device with no parental policy at
 * all (the owner's own "Modo Guarda"/SOS) — the exact reason
 * AppBlockSirenService already got its own service before this one.
 *
 * WHY continuous TYPE_ACCELEROMETER and not TYPE_SIGNIFICANT_MOTION: the
 * "significant motion" sensor is a one-shot TRIGGER sensor (it disarms
 * itself the instant it fires and has to be explicitly re-armed) built to
 * answer "has the device started moving" (e.g. picked up and walked with) —
 * it hands back no magnitude at all, so there is no way to tell a grab-and-
 * run apart from an ordinary walk with it, and no data to calibrate a
 * threshold against. The continuous accelerometer is the only sensor that
 * gives the magnitude the 2.2G threshold actually needs.
 *
 * SAMPLING RATE: SENSOR_DELAY_UI (~60ms / ~16Hz), deliberately NOT
 * SENSOR_DELAY_GAME (~20ms / ~50Hz). A snatch spike lasts a fraction of a
 * second — SENSOR_DELAY_NORMAL (~200ms / ~5Hz) risks landing between two
 * samples and missing the peak outright, but GAME's extra rate buys no real
 * detection benefit for an event this coarse while costing more CPU wakeups
 * for no reason. UI is the deliberate middle ground.
 *
 * BATTERY COST — STATED HONESTLY, NOT MEASURED ON A DEVICE (that's the open
 * item — see the team report this ships with): this keeps the process alive
 * 24h via a foreground service, plus a continuously-registered accelerometer
 * listener, for as long as "Modo Guarda" stays armed. What can be said by
 * design rather than by measurement: (1) each callback only computes a
 * magnitude and compares it to a threshold — trivial CPU per sample; (2) on
 * devices with a hardware low-power sensor hub (most modern Android
 * hardware) the accelerometer itself is cheap even sampled continuously, but
 * SENSOR_DELAY_UI still keeps the SoC from reaching its deepest idle states
 * between samples, and THAT is the real cost, not the sensor read itself;
 * (3) the foreground service holding the process out of Doze is the bigger,
 * structural cost, independent of sampling rate — the same price
 * AppBlockShieldService already charges on a child device. Do not promise
 * "no battery impact" anywhere downstream of this comment; it has not been
 * measured. Next step: Settings → Battery → per-app usage after 24h armed.
 *
 * SCREEN OFF / CPU SUSPENDED (07 ALTO-3, fixed 2026-12-06): a regular
 * accelerometer does NOT wake the CPU -- with the screen off and the phone on
 * battery its events sit in the sensor-hub FIFO until something else wakes the
 * device, so the alarm could arrive late or never, exactly while the phone is
 * in a pocket. Two paths, chosen at start and LOGGED (tag wardyou-antifurto,
 * line "caminho de deteccao"):
 *  1. WAKE-UP accelerometer (`getDefaultSensor(TYPE_ACCELEROMETER, true)`):
 *     the hub wakes the CPU only when it delivers. Batched with up to
 *     BATCH_LATENCY_US so the AP is woken ~1x/s, not 16x/s; the confirmation
 *     logic uses event.timestamp (not delivery time) so a batch does not look
 *     like one instant. Battery cost: small; this is the same mechanism step
 *     counters use. Not measured on a device.
 *  2. No wake-up variant on the device: regular accelerometer + a
 *     PARTIAL_WAKE_LOCK held ONLY while this service lives (= while the Modo
 *     Guarda is armed; released in onDestroy, i.e. on disarm / stopService).
 *     Battery cost: HIGH -- the CPU can never suspend, a continuous few
 *     tens of mA (order of several % per hour; a full day armed can cost a large
 *     part of the battery). Play Vitals also flags "stuck partial wake locks"
 *     above ~1 h/24 h with the screen off, so this path should stay the rare
 *     exception. Never use it when path 1 exists.
 *
 * CALIBRATION: THRESHOLD_G below has never been tuned against real-world
 * data (tracked in SUMMARY.md). It is confirmed to fire for a deliberate,
 * hard shake (founder test, 2026-09-13) — it is NOT confirmed to avoid
 * false positives from a dropped bag, a hard pothole, etc. Every peak above
 * NOTABLE_G is logged (tag "wardyou-antifurto") specifically so the next
 * round can calibrate from real magnitudes instead of another guess.
 */
class AppBlockAntifurtoService : Service(), SensorEventListener {
  companion object {
    private const val WATCH_CHANNEL_ID = "wardyou_antifurto_watch"
    private const val WATCH_NOTIFICATION_ID = 4214
    private const val TRIGGER_CHANNEL_ID = "wardyou_antifurto_trigger"
    private const val TRIGGER_NOTIFICATION_ID = 4215

    /** Alarm answered by the owner: "sudden movement detected" must not stay in the shade. */
    fun clearTriggerNotification(context: Context) {
      (context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.cancel(TRIGGER_NOTIFICATION_ID)
    }
    const val LOG_TAG = "wardyou-antifurto"

    // Same value as the retired JS detector (useRushDetection.ts) — see the
    // CALIBRATION note above. Do not change this without real-device data.
    // Subido de 2.2 para 2.8 em 13/09. 2.2 vinha de um palpite de quando a
    // deteccao so rodava em primeiro plano; com o detector nativo 24h,
    // manuseio comum (pousar na mesa, guardar no bolso) passava desse valor o
    // tempo todo. Sacudidas deliberadas medidas no aparelho deram 2.30G a
    // 6.79G, entao 2.8 continua bem abaixo de um arranque de verdade.
    private const val THRESHOLD_G = 2.8f

    /** Quantas leituras acima do limiar confirmam um arranque. */
    private const val CONFIRM_SAMPLES = 3

    /** Janela em que essas leituras precisam cair. A ~16Hz (SENSOR_DELAY_UI)
     *  cabem ~8 amostras aqui -- exigir 3 pede aceleracao SUSTENTADA, nao um
     *  esbarrao. */
    private const val CONFIRM_WINDOW_MS = 500L

    // Silencio do detector APOS um disparo CONFIRMADO (M4). Era 5s (COOLDOWN_MS),
    // so o bastante para uma sacudida continua nao disparar varias vezes por
    // segundo -- mas um ladrao correndo sustenta aceleracao por muito mais que
    // 5s, e a cada 5s saia nonce novo, nova full-screen intent e nova trava de
    // tela, empilhando alarmes sobre o que ja esta tocando. 30s cobre a fuga
    // inicial; a sirene em si (AppBlockSirenPlayer) segue tocando durante e
    // depois dessa janela, e se o aparelho continuar sendo arrancado apos ela,
    // um novo disparo e legitimo. Nao afeta o PRIMEIRO disparo: lastTriggerAt
    // so e gravado quando a confirmacao passa. Separado da janela de
    // arrependimento de 5s da sirene (GRACE_MS).
    private const val RETRIGGER_QUIET_MS = 30_000L

    // Heartbeat do sensor (M2): a cada HEARTBEAT_MS confere se chegou alguma
    // amostra nos ultimos SENSOR_SILENCE_MS. No caminho wake-up com batching de
    // 1s as amostras chegam em lote ~1x/s, entao 60s de silencio e folga larga;
    // silencio maior que isso com o servico vivo = o registro morreu (HAL
    // reiniciou, sensor hub travou, OEM cortou o listener) e a deteccao esta
    // cega sem ninguem saber.
    private const val HEARTBEAT_MS = 30_000L
    private const val SENSOR_SILENCE_MS = 60_000L

    // Janela de arrependimento antes da sirene tocar — espelha GRACE_SECONDS
    // em AntifurtoAlarmOverlay.tsx. Duplicated as a constant (not shared
    // across the JS/Kotlin boundary) because native must be able to arm the
    // real deadline with zero JS involvement; keep the two in sync by hand
    // if this ever changes.
    private const val GRACE_MS = 5_000L

    /** Atraso da trava de tela, para a sirene e o full-screen intent saírem
     *  com o app ainda em primeiro plano. Mesmo valor que o caminho JS usava. */
    private const val LOCK_DELAY_MS = 1_200L

    // Floor for a magnitude worth logging even when it does NOT cross
    // THRESHOLD_G — calibration data for peaks that almost triggered. Below
    // this is ordinary pocket/handbag jostling, walking, etc.
    private const val NOTABLE_G = 1.5f
    private const val LOG_MIN_INTERVAL_MS = 250L

    /** Maximum sensor batching (wake-up path only): ~16 samples at SENSOR_DELAY_UI.
     *  Applied only if the sensor's FIFO can hold it (see onCreate). */
    private const val BATCH_LATENCY_US = 1_000_000
    /** ~SENSOR_DELAY_UI in microseconds (the 4-arg registerListener takes us). */
    private const val SAMPLING_PERIOD_US = 66_667
    /** Events older than this at delivery are logged as late (A2 test). */
    private const val LATE_EVENT_MS = 2_000L

    fun start(context: Context) {
      val intent = Intent(context, AppBlockAntifurtoService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent)
        else context.startService(intent)
      } catch (e: Exception) {
        // Background-start restriction on some OEM/Android combos. Nothing
        // else can be done from here; the watchdog tick will retry later
        // (see AppBlockBootReceiver / AppBlockWatchdog).
        Log.w(LOG_TAG, "start() falhou: ${e.javaClass.simpleName}")
      }
    }

    fun stop(context: Context) {
      try {
        context.stopService(Intent(context, AppBlockAntifurtoService::class.java))
      } catch (e: Exception) {
        // ignore
      }
    }
  }

  private val lockHandler = Handler(Looper.getMainLooper())
  private var sensorManager: SensorManager? = null
  /** Carimbos das ultimas leituras acima do limiar (anel), para exigir
   *  confirmacao antes de disparar. Ver onSensorChanged. */
  private val spikeTimes = LongArray(CONFIRM_SAMPLES)
  private var spikeIndex = 0
  private var lastTriggerAt = 0L
  private var lastLogAt = 0L
  /** Only held on the no-wake-up-sensor fallback path; see class doc. */
  private var wakeLock: PowerManager.WakeLock? = null
  private var detectionPath = "nenhum"

  /** SOS enviado pelo proprio servico (sem JS) -- ver AppBlockAntifurtoRemote. */
  private var remote: AppBlockAntifurtoRemote? = null

  // M2: o que foi registrado em onCreate, para o heartbeat refazer EXATAMENTE
  // o mesmo registro (mesmo sensor, mesma taxa, mesmo batching).
  private var activeSensor: Sensor? = null
  private var activeLatencyUs = 0
  private var activeWakeUp = false
  /** elapsedRealtime da ultima amostra recebida (ou do registro, ate chegar a
   *  primeira). Escrito na main thread (callback do sensor) e lido no heartbeat
   *  (tambem main looper) -- sem necessidade de sincronizar. */
  private var lastSampleAt = 0L
  private var lastHeartbeatAt = 0L
  private val heartbeat = object : Runnable {
    override fun run() {
      checkSensorAlive()
      lockHandler.postDelayed(this, HEARTBEAT_MS)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    val sm = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    sensorManager = sm
    if (sm == null) {
      Log.w(LOG_TAG, "SensorManager indisponivel -- deteccao automatica indisponivel")
      return
    }
    // Path 1: wake-up accelerometer (CPU stays free to suspend between batches).
    val wakeUpSensor = try {
      sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER, true)
    } catch (e: Exception) {
      null
    }
    if (wakeUpSensor != null) {
      // Batch only if the hub FIFO can actually hold ~1 s of samples.
      val latencyUs = if (wakeUpSensor.fifoMaxEventCount >= 32) BATCH_LATENCY_US else 0
      val ok = try {
        sm.registerListener(this, wakeUpSensor, SAMPLING_PERIOD_US, latencyUs)
      } catch (e: Exception) {
        false
      }
      if (ok) {
        detectionPath = "sensor-wakeup"
        activeSensor = wakeUpSensor
        activeLatencyUs = latencyUs
        activeWakeUp = true
        startHeartbeat()
        Log.i(
          LOG_TAG,
          "caminho de deteccao: sensor-wakeup (acelerometro que acorda a CPU) batchUs=$latencyUs " +
            "fifo=${wakeUpSensor.fifoMaxEventCount}",
        )
        return
      }
      Log.w(LOG_TAG, "registro do acelerometro wake-up recusado -- caindo para o wakelock")
    }
    // Path 2: regular accelerometer + partial wakelock, only while armed.
    val accelerometer = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    if (accelerometer == null) {
      // Confirmed possible on some low-end/emulator devices with no
      // accelerometer at all — antifurto detection simply cannot run there.
      // The FGS still starts (so canLockScreen/SOS stay reachable manually);
      // there is nothing else to fall back to for automatic detection.
      Log.w(LOG_TAG, "aparelho sem TYPE_ACCELEROMETER -- deteccao automatica indisponivel")
      return
    }
    sm.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_UI)
    activeSensor = accelerometer
    activeWakeUp = false
    startHeartbeat()
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
      val lock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wardyou:antifurto")
      lock?.setReferenceCounted(false)
      lock?.acquire()
      wakeLock = lock
      detectionPath = "wakelock-parcial"
      Log.w(
        LOG_TAG,
        "caminho de deteccao: wakelock-parcial (aparelho sem acelerometro wake-up) -- " +
          "CPU nao suspende enquanto o Modo Guarda estiver armado; custo de bateria ALTO",
      )
    } catch (e: Exception) {
      detectionPath = "acelerometro-comum-sem-wakelock"
      Log.w(
        LOG_TAG,
        "wakelock indisponivel: " + e.javaClass.simpleName + " -- deteccao com a tela apagada NAO garantida",
      )
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      startForeground(WATCH_NOTIFICATION_ID, buildWatchNotification())
    } catch (e: Exception) {
      // Android 12+ ForegroundServiceStartNotAllowedException / SecurityException.
      // Uncaught it kills the whole process (and the accessibility service that
      // lives in it). Without foreground status the OS stops delivering
      // accelerometer events to a background app anyway (Android 9+), so there
      // is nothing useful to keep alive: stop, and let the watchdog tick
      // (exact alarm = FGS-start exemption) bring the detector back.
      Log.w(LOG_TAG, "startForeground falhou: " + e.javaClass.simpleName + " -- detector encerrado")
      stopSelf()
      return START_NOT_STICKY
    }
    return START_STICKY
  }

  /** Mirrors AppBlockShieldService.onTaskRemoved: stopWithTask="false" in the
   *  manifest already keeps this alive through a plain Recents swipe, but
   *  some OEMs (confirmed: MIUI SwipeUpClean) kill the whole process anyway —
   *  re-arm the shared watchdog and restart immediately when that happens. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    val context = applicationContext
    if (AppBlockPrefs.isAntifurtoArmed(context)) {
      AppBlockWatchdog.schedule(context)
      start(context)
    }
    super.onTaskRemoved(rootIntent)
  }

  private fun startHeartbeat() {
    val agora = SystemClock.elapsedRealtime()
    lastSampleAt = agora
    lastHeartbeatAt = agora
    lockHandler.removeCallbacks(heartbeat)
    lockHandler.postDelayed(heartbeat, HEARTBEAT_MS)
  }

  /**
   * M2: o servico pode estar VIVO com o sensor MUDO (HAL do sensor reiniciou,
   * hub travou, OEM derrubou o listener) -- o foreground service segue la, a
   * notificacao diz "vigiando", e nada detecta. Se ficou SENSOR_SILENCE_MS sem
   * nenhuma amostra, desregistra e registra de novo pelo MESMO caminho de
   * onCreate. O wakelock (caminho 2) nao e tocado: continua seguro.
   */
  private fun checkSensorAlive() {
    val agora = SystemClock.elapsedRealtime()
    // Se o proprio heartbeat atrasou muito, a CPU dormiu (caminho wake-up sem
    // wakelock): o silencio medido inclui o sono e as amostras do lote ainda
    // podem estar na fila de entrega. Rearmar por isso seria alarme falso do
    // heartbeat; recomeca a contagem e confere de novo no proximo ciclo.
    val atrasoHeartbeat = agora - lastHeartbeatAt
    lastHeartbeatAt = agora
    if (atrasoHeartbeat > HEARTBEAT_MS * 2) {
      Log.i(LOG_TAG, "heartbeat atrasado ${atrasoHeartbeat / 1000}s (CPU dormiu) -- conferencia adiada")
      return
    }
    val mudoMs = agora - lastSampleAt
    if (mudoMs <= SENSOR_SILENCE_MS) return
    val sm = sensorManager
    val sensor = activeSensor
    if (sm == null || sensor == null) return
    try {
      sm.unregisterListener(this)
    } catch (e: Exception) {
      // ignore: vamos registrar de novo de qualquer jeito
    }
    val ok = try {
      if (activeWakeUp) sm.registerListener(this, sensor, SAMPLING_PERIOD_US, activeLatencyUs)
      else sm.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "re-registro do sensor lancou " + e.javaClass.simpleName)
      false
    }
    // Zera a contagem mesmo se falhou: tenta de novo daqui a SENSOR_SILENCE_MS,
    // nao a cada 30s (evita martelar o SensorManager e inundar o log).
    lastSampleAt = agora
    if (ok) {
      Log.w(LOG_TAG, "sensor mudo ha ${mudoMs / 1000}s -- re-registrado caminho=$detectionPath")
    } else {
      Log.e(LOG_TAG, "sensor mudo ha ${mudoMs / 1000}s -- re-registro RECUSADO caminho=$detectionPath")
    }
  }

  override fun onDestroy() {
    lockHandler.removeCallbacks(heartbeat)
    try {
      remote?.stop()
    } catch (e: Exception) {
      // ignore
    }
    remote = null
    try {
      sensorManager?.unregisterListener(this)
    } catch (e: Exception) {
      // ignore
    }
    // Release the wakelock on EVERY exit path of the service (disarm,
    // stopService, startForeground failure -> stopSelf, process teardown).
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (e: Exception) {
      // ignore
    }
    if (wakeLock != null) Log.i(LOG_TAG, "wakelock liberado (Modo Guarda desarmado/servico encerrado)")
    wakeLock = null
    super.onDestroy()
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    // Nothing to do — a coarse accuracy reading still carries a usable
    // magnitude for this purpose (we're not doing orientation-sensitive work).
  }

  override fun onSensorChanged(event: SensorEvent) {
    lastSampleAt = SystemClock.elapsedRealtime() // M2: prova de vida para o heartbeat
    val gX = event.values[0] / SensorManager.STANDARD_GRAVITY
    val gY = event.values[1] / SensorManager.STANDARD_GRAVITY
    val gZ = event.values[2] / SensorManager.STANDARD_GRAVITY
    val magnitude = sqrt((gX * gX + gY * gY + gZ * gZ).toDouble()).toFloat()

    val now = System.currentTimeMillis()
    // Time of the SAMPLE, not of its delivery: with a wake-up/batched sensor (or
    // after a CPU suspend) several samples arrive in one burst, and stamping
    // them all "now" would let three unrelated bumps pass the confirmation
    // window as if they were one sustained pull. event.timestamp is
    // elapsed-realtime based on all supported devices; only differences are used.
    val eventMs = event.timestamp / 1_000_000L
    if (magnitude >= NOTABLE_G && now - lastLogAt >= LOG_MIN_INTERVAL_MS) {
      lastLogAt = now
      // CALIBRATION DATA — see the class doc. Never log x/y/z raw or
      // anything else identifying; just the scalar magnitude.
      Log.i(LOG_TAG, "peak magnitude=" + String.format("%.2f", magnitude) + "G threshold=" + THRESHOLD_G + "G")
    }

    if (magnitude < THRESHOLD_G) return
    if (now - lastTriggerAt < RETRIGGER_QUIET_MS) return

    // CONFIRMACAO, nao pico isolado.
    //
    // So o limiar nao basta, e o fundador provou isso em uso real ("qualquer
    // coisa aciona"): pousar o telefone na mesa, guarda-lo no bolso ou pega-lo
    // depressa produzem um pico unico de 2-3G. Ate 13/09 isso nunca aparecera
    // porque a deteccao era em JS e so rodava com o app ABERTO na tela de SOS
    // -- uma fracao minuscula do tempo, quase sempre com o aparelho parado na
    // mao. O limiar nunca tinha sido exercitado de verdade; ao virar 24h
    // nativo, virou alarme falso constante.
    //
    // A diferenca entre um esbarrao e um arranque nao esta na altura do pico,
    // esta na DURACAO: um esbarrao e uma amostra, um arranque sao varias
    // amostras seguidas de aceleracao alta enquanto o braco puxa o aparelho.
    // Entao exigimos CONFIRM_SAMPLES leituras acima do limiar dentro de
    // CONFIRM_WINDOW_MS. Pico solitario e descartado -- e LOGADO, para
    // continuarmos calibrando com dado real em vez de palpite.
    spikeTimes[spikeIndex] = eventMs
    spikeIndex = (spikeIndex + 1) % spikeTimes.size
    val recentes = spikeTimes.count { it > 0L && eventMs - it in 0L..CONFIRM_WINDOW_MS }
    if (recentes < CONFIRM_SAMPLES) {
      Log.i(
        LOG_TAG,
        "pico " + String.format("%.2f", magnitude) + "G sem confirmacao (" +
          recentes + "/" + CONFIRM_SAMPLES + " em " + CONFIRM_WINDOW_MS + "ms) -- ignorado",
      )
      return
    }
    lastTriggerAt = now
    spikeTimes.fill(0L)
    // How late did the hub hand us this sample? On the A2 test (screen off,
    // phone on battery) this line is the measurement that decides whether the
    // wake-up path really works.
    val ageMs = SystemClock.elapsedRealtimeNanos() / 1_000_000L - eventMs
    if (ageMs > LATE_EVENT_MS) {
      Log.w(LOG_TAG, "amostra ATRASADA ageMs=$ageMs caminho=$detectionPath")
    } else {
      Log.i(LOG_TAG, "amostra no prazo ageMs=$ageMs caminho=$detectionPath")
    }
    handleTrigger(now)
  }

  private fun handleTrigger(atMs: Long) {
    Log.i(LOG_TAG, "TRIGGER magnitude>=${THRESHOLD_G}G")
    val context = applicationContext
    // ORDEM IMPORTA, e a primeira versao errou nisto: a sirene e o despertar do
    // app vem ANTES da trava de tela.
    //
    // Travar a tela manda o app para segundo plano, e a partir do Android 12
    // subir um foreground service com o app em segundo plano e barrado
    // (ForegroundServiceStartNotAllowedException). Com a trava em primeiro
    // lugar, AppBlockSirenService.start() caia exatamente nessa restricao --
    // e em SILENCIO, porque este caminho engole excecao e nao tinha log
    // nenhum. Sintoma em aparelho (Redmi, Android 12): o alarme disparava e a
    // sirene nao tocava. O caminho antigo, em JS, sempre armou a sirene
    // primeiro e travou 1,2s depois; foi essa ordem que se perdeu ao migrar
    // para o nativo.
    if (AppBlockPrefs.isAntifurtoSoundEnabled(context)) {
      AppBlockSirenService.start(context)
      val armada = AppBlockSirenPlayer.startDelayed(context, GRACE_MS)
      Log.i(LOG_TAG, "sirene armada=$armada delayMs=$GRACE_MS")
    } else {
      Log.i(LOG_TAG, "sirene desligada pelo usuario -- so trava e SOS")
    }
    // SOS nativo: thread de fundo propria, nao bloqueia nada abaixo. Sai ANTES da
    // trava de tela (a rede nao depende da tela) e sem esperar o app acordar.
    startRemoteSos(atMs)
    wakeAppForSos(context, atMs)
    // A trava fecha a sequencia, com o mesmo atraso curto que o caminho JS
    // usava: da tempo de o service da sirene subir e de a notificacao de
    // full-screen intent sair, ambos enquanto o app ainda conta como visivel.
    lockHandler.postDelayed({
      // Logar o RESULTADO, nao a intencao. Ate 13/09 esta linha dizia
      // "travando a tela" sempre, mesmo quando lockNow() devolvia false --
      // e ela devolve false toda vez que nao ha Device Admin ativo (nem
      // acessibilidade ligada), que e exatamente o caso em que o fundador
      // viu o alarme disparar sem a tela bloquear. D10: o caminho do Modo
      // Guarda e o Device Admin (force-lock); a acessibilidade so entra se ja
      // estiver rodando (aparelho de crianca).
      val via = AppBlockLock.lockNowVia(context)
      if (via == null) {
        Log.w(LOG_TAG, "tela NAO travou -- sem Device Admin ativo (e sem acessibilidade rodando)")
      } else {
        Log.i(LOG_TAG, "pedido de trava emitido via=$via -- verificando o keyguard")
        // lockNow()/performGlobalAction sao fire-and-forget: confirmar o
        // resultado de verdade, meio segundo depois.
        lockHandler.postDelayed({
          when (AppBlockLock.isKeyguardShowing(context)) {
            true -> Log.i(LOG_TAG, "tela TRAVADA via=$via (keyguard ativo)")
            false -> Log.w(LOG_TAG, "pedido de trava via=$via, mas o keyguard NAO esta ativo")
            null -> Log.w(LOG_TAG, "pedido de trava via=$via; keyguard nao pode ser medido")
          }
        }, 700L)
      }
    }, LOCK_DELAY_MS)
  }

  private fun startRemoteSos(atMs: Long) {
    try {
      val r = remote ?: AppBlockAntifurtoRemote(applicationContext).also { remote = it }
      r.start(atMs)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "SOS nativo falhou ao iniciar: ${e.javaClass.simpleName}")
    }
  }

  /**
   * Traz a MainActivity para frente via deep link — mesmo mecanismo (full-
   * screen-intent notification) já usado pelo painel de app bloqueado, ver
   * AppBlockOverlay.fireFullScreenIntent. O SOS precisa de rede e do token de
   * sessão, que só o JS tem; a tela que recebe este link (app/
   * antifurto-triggered.tsx) lê `at` e usa O MESMO relógio de parede que já
   * armou a sirene acima em vez de reiniciar a própria janela de 5s — reiniciá-la
   * empurraria o disparo real para mais tarde toda vez que o app demorasse a
   * acordar, o que enfraqueceria a janela em vez de só desenhá-la.
   *
   * HONEST LIMIT — unverified on-device: a full-screen-intent notification is
   * the same best-effort mechanism AppBlockOverlay already relies on for the
   * blocked-app panel, with the same documented OEM caveats (some builds
   * suppress background activity starts even for this). If it's suppressed
   * here, the lock and the siren still fire (nothing above this method
   * depends on it) but the SOS alert would NOT go out — see the team report
   * this ships with for why this is flagged as needing a real-device test,
   * not assumed to work.
   */
  private fun wakeAppForSos(context: Context, atMs: Long) {
    try {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      // Logar o RESULTADO, nao a intencao: no Android 14+ a permissao
      // USE_FULL_SCREEN_INTENT e REVOGADA por padrao para apps que a Play nao
      // classifica como ligacao/alarme, e sem ela esta notificacao vira um
      // heads-up comum -- o app nao acorda e o SOS automatico nao sai.
      if (Build.VERSION.SDK_INT >= 34 && !nm.canUseFullScreenIntent()) {
        Log.w(LOG_TAG, "USE_FULL_SCREEN_INTENT NEGADA (Android 14+) -- app nao sera acordado sobre a tela")
      }
      if (!nm.areNotificationsEnabled()) {
        Log.w(LOG_TAG, "notificacoes DESLIGADAS -- full-screen intent nao sera exibido")
      }
      if (Build.VERSION.SDK_INT >= 26) {
        val ch = NotificationChannel(
          TRIGGER_CHANNEL_ID,
          AppBlockLang.text(this, R.string.antifurto_trigger_channel),
          NotificationManager.IMPORTANCE_HIGH,
        )
        nm.createNotificationChannel(ch)
      }
      // E16: the link carries a one-time token minted HERE. The JS route
      // (app/antifurto-triggered.tsx) refuses to fire the SOS / lock without
      // it, so a link opened by a web page or another app does nothing.
      val nonce = AppBlockPrefs.issueAntifurtoNonce(context)
      val uri = Uri.parse("wardyou://antifurto-triggered?at=$atMs&n=$nonce")
      val activityIntent = Intent(Intent.ACTION_VIEW, uri).apply {
        setPackage(context.packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val pi = PendingIntent.getActivity(context, 3, activityIntent, flags)
      val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
        .takeIf { it != 0 } ?: resources.getIdentifier("ic_launcher", "mipmap", packageName)
      val builder = if (Build.VERSION.SDK_INT >= 26) {
        Notification.Builder(context, TRIGGER_CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION") Notification.Builder(context)
      }
      val notif = builder
        .setContentTitle(AppBlockLang.text(this, R.string.antifurto_trigger_title))
        .setContentText(AppBlockLang.text(this, R.string.antifurto_trigger_body))
        .setSmallIcon(icon)
        .setCategory(Notification.CATEGORY_CALL)
        .setPriority(@Suppress("DEPRECATION") Notification.PRIORITY_MAX)
        .setAutoCancel(true)
        .setFullScreenIntent(pi, true)
        .build()
      nm.notify(TRIGGER_NOTIFICATION_ID, notif)
      // Best-effort direct start too, alongside the FSI notification above —
      // harmless no-op if the OS's background-activity-start restriction
      // blocks it (the FSI is the real delivery path in that case).
      try {
        context.startActivity(activityIntent)
      } catch (e: Exception) {
        // ignore — see the honest-limit note above
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "wakeAppForSos falhou: ${e.javaClass.simpleName}")
    }
  }

  private fun buildWatchNotification(): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(
        WATCH_CHANNEL_ID,
        AppBlockLang.text(this, R.string.antifurto_watch_channel),
        // MIN: this is the always-on keep-alive notification, not the alert —
        // same choice as AppBlockShieldService's own channel.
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

    val icon = resources.getIdentifier("notification_icon", "drawable", packageName)
      .takeIf { it != 0 } ?: resources.getIdentifier("ic_launcher", "mipmap", packageName)

    val builder = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(this, WATCH_CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(this)
    }
    return builder
      .setContentTitle(AppBlockLang.text(this, R.string.antifurto_watch_title))
      .setContentText(AppBlockLang.text(this, R.string.antifurto_watch_body))
      .setSmallIcon(icon)
      .setOngoing(true)
      .apply { if (contentIntent != null) setContentIntent(contentIntent) }
      .build()
  }
}
