package expo.modules.appblock

import android.content.Context
import android.media.AudioAttributes
import android.app.NotificationManager
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.util.Log
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * Anti-theft siren playback engine (see AntifurtoAlarmOverlay.tsx for the JS
 * side and the 2026-09-12 field report this answers).
 *
 * Two bugs were reported after the screen-lock itself started working:
 *
 *  1. "Bloqueou, mas a sirene não tocou" (intermittent). Root cause: the old
 *     JS path called `setAudioModeAsync(...).catch(() => {})` — fire-and-
 *     forget — then `player.play()` immediately, then scheduled the screen
 *     lock on an independent timer. Three uncoordinated async things racing.
 *     Worse, once the screen locks the RN JS timer manager can pause ALL JS
 *     timers (confirmed 2026-09-12 as the root cause of a separate
 *     trip-location bug the same day) — so anything still depending on a JS
 *     `await`/`setTimeout` after that point is not reliable.
 *
 *  2. "O ladrão não pode abaixar o volume." `player.volume` (expo-audio) is
 *     player-level gain, not the system STREAM_ALARM volume — the physical
 *     volume-down button was untouched by it.
 *
 * This class fixes both by moving the whole siren OFF the JS runtime:
 *  - `start()` builds and prepares the MediaPlayer with `prepare()`
 *    (SYNCHRONOUS — blocks the calling thread until the engine is genuinely
 *    ready), then calls `start()` before returning. By the time this
 *    function returns `true`, the siren is audibly playing — there is
 *    nothing left to race against the screen lock. See
 *    AppBlockModule.startSiren(), called synchronously (JSI, like
 *    nativeLog()) so the JS caller only schedules the lock AFTER this is
 *    confirmed.
 *  - Volume enforcement runs as a `Handler(Looper.getMainLooper())` loop —
 *    Android's native main-thread Looper, NOT a JS timer — so it keeps
 *    ticking after the screen locks and the RN JS timers pause. Every tick
 *    it re-asserts STREAM_ALARM to max if anything (a physical volume-down
 *    press) took it below that.
 *
 * STREAM_ALARM specifically because it's the one stream Android will not let
 * silent/DND mode mute (the same stream a wake-up alarm clock uses) — see
 * AppBlockSirenService for the foreground-service half of this design and
 * why USAGE_ALARM was chosen over a plain media stream.
 *
 * HONEST LIMIT (do not promise otherwise): Android has no public API to
 * disable the physical volume keys, and no confirmed way to intercept them
 * while the keyguard is showing (AccessibilityService.onKeyEvent filtering
 * is not documented or verified to fire past the lock screen — see the
 * design note this ships with). So a thief CAN still press volume-down; the
 * loop below simply reasserts max within ~300ms, faster than sustained
 * button-mashing can hold it silent for any conversationally useful window.
 */
object AppBlockSirenPlayer {
  private const val REASSERT_INTERVAL_MS = 300L
  // Mesma tag do detector (adb logcat -s wardyou-antifurto). Ate 2026-09-13
  // esta classe nao tinha UM log: quando a sirene nao tocava, nao havia como
  // saber se ela falhou ao preparar, se o recurso sumiu do APK, ou se nem
  // chegou a ser chamada. Um alarme que falha calado e o pior tipo de falha
  // num produto de seguranca -- e foi exatamente o que aconteceu.
  private const val LOG_TAG = "wardyou-antifurto"

  @Volatile
  private var mediaPlayer: MediaPlayer? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private val handler = Handler(Looper.getMainLooper())
  private var maxAlarmVolume = 0

  // A4: reinicios do player (erro do MediaPlayer ou "deveria tocar e nao toca").
  // Sem teto, um erro permanente (recurso corrompido, mediaserver em crash
  // loop) viraria um laco quente a cada 300ms; com teto, no maximo
  // MAX_RESTARTS por RESTART_WINDOW_MS -- e como a janela desliza, a sirene
  // volta a tentar sozinha depois, em vez de ficar muda para sempre.
  private const val MAX_RESTARTS = 5
  private const val RESTART_WINDOW_MS = 60_000L
  private val restartTimes = ArrayDeque<Long>()
  private var restartLimitLogged = false

  /** A sirene DEVE estar tocando (start() concluiu e ninguem chamou stop()).
   *  E isto -- nao `mediaPlayer != null` -- que mantem o laco vivo: se o
   *  player morrer, o laco precisa continuar para ressuscita-lo. */
  @Volatile
  private var wanted = false

  /** O som atual e o "Sinal Alto" (responsavel tocando o aparelho), nao o
   *  antifurto. Muda DUAS coisas: o laco de 300 ms NAO briga com o botao de
   *  volume (quem quer baixar o volume de um toque da familia pode; so o
   *  antifurto -- um ladrao -- nao pode), e o fim por tempo/botao "Parar" so
   *  vale enquanto este for o dono do player (AppBlockRing). Qualquer disparo
   *  do antifurto (start/startDelayed) tira o player do modo toque. */
  @Volatile
  private var ringMode = false

  fun isRingMode(): Boolean = ringMode && wanted

  /** Evita 3 logs/s se setStreamVolume ficar recusado no laco: uma linha por
   *  sequencia de falhas, e outra quando voltar a funcionar. */
  private var volumeFailLogged = false
  private var reassertLogged = 0
  private const val MAX_REASSERT_LOGS = 20

  private val reassertVolume = object : Runnable {
    override fun run() {
      val context = lastContext
      if (!wanted || context == null) return
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val atual = am?.getStreamVolume(AudioManager.STREAM_ALARM) ?: maxAlarmVolume
        if (am != null && !ringMode && atual < maxAlarmVolume) {
          try {
            am.setStreamVolume(AudioManager.STREAM_ALARM, maxAlarmVolume, 0)
            // Prova de que a defesa contra o volume-down funciona: sem esta
            // linha o laco so aparecia no log quando FALHAVA. Teto por sirene
            // para um ladrao martelando o botao nao inundar o log.
            if (reassertLogged < MAX_REASSERT_LOGS) {
              reassertLogged++
              Log.i(LOG_TAG, "volume baixado para $atual/$maxAlarmVolume com a sirene tocando -- devolvido ao maximo")
            }
            if (volumeFailLogged) {
              Log.i(LOG_TAG, "setStreamVolume voltou a funcionar no laco de reassercao")
              volumeFailLogged = false
            }
          } catch (e: Exception) {
            if (!volumeFailLogged) {
              volumeFailLogged = true
              Log.w(LOG_TAG, "laco de volume: setStreamVolume recusado: " + e.javaClass.simpleName)
            }
          }
        }
      } catch (e: Exception) {
        // best-effort — worst case one tick is silently skipped, the next
        // one (300ms later) tries again
      }
      // A4: chamada recebida, perda de foco ou morte do mediaserver deixavam o
      // laco de volume girando SEM som nenhum. Se deveria tocar e nao toca,
      // reinicia (com teto, ver tryRestart).
      val playing = try {
        mediaPlayer?.isPlaying == true
      } catch (e: Exception) {
        false // IllegalStateException: player em estado de erro
      }
      if (!playing) tryRestart("player nao esta tocando no tick")
      // removeCallbacks antes de repostar: tryRestart -> start() ja posta o
      // laco, e sem isto passariam a existir dois lacos em paralelo.
      handler.removeCallbacks(this)
      handler.postDelayed(this, REASSERT_INTERVAL_MS)
    }
  }

  /** applicationContext from the last start() — used by the reassert loop,
   *  which has no context of its own once queued on the Handler. */
  @Volatile
  private var lastContext: Context? = null

  /** Pending delayed start (see startDelayed), so stop() can cancel it. */
  private var pendingStart: Runnable? = null

  // --- Teste da sirene (botao "Testar sirene", volume reduzido) ---
  // Mesmo asset, mesmo STREAM_ALARM, mesmos atributos de audio do disparo real
  // -- o que se testa e o caminho de verdade --, mas SEM o laco que forca o
  // volume ao maximo e com fim automatico. O volume do dono e salvo e
  // devolvido pelo mesmo mecanismo da sirene real (A5).
  @Volatile
  private var testMode = false
  private val endTestRunnable = Runnable { endTest("tempo esgotado") }

  /**
   * Toca a sirene por `durationMs` em `volumeFraction` do maximo do
   * STREAM_ALARM. Resultado (string, para o JS decidir o que dizer):
   *  - "playing": tocando, volume aplicado.
   *  - "silenced": tocando, mas o aparelho esta em silencio TOTAL
   *    (interruption filter NONE) -- nesse modo nem alarme se ouve.
   *  - "busy": sirene real tocando ou armada; o teste nao interfere.
   *  - "failed": nao conseguiu tocar (log diz por que).
   */
  @Synchronized
  fun startTest(context: Context, durationMs: Long, volumeFraction: Float): String {
    val appContext = context.applicationContext
    if (wanted || pendingStart != null) return "busy"
    if (testMode) endTestLocked(restoreVolume = false)
    lastContext = appContext
    return try {
      val am = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return "failed"
      val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
      val atual = am.getStreamVolume(AudioManager.STREAM_ALARM)
      AppBlockPrefs.saveSirenPrevVolumeIfAbsent(appContext, atual)
      val alvo = Math.round(max * volumeFraction.coerceIn(0.05f, 1f)).coerceIn(1, max)
      try {
        am.setStreamVolume(AudioManager.STREAM_ALARM, alvo, 0)
      } catch (e: Exception) {
        Log.w(LOG_TAG, "teste: setStreamVolume recusado: " + e.javaClass.simpleName)
      }
      val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      val resId = appContext.resources.getIdentifier("siren", "raw", appContext.packageName)
      if (resId == 0) {
        Log.e(LOG_TAG, "teste: recurso raw/siren AUSENTE deste APK")
        restoreAlarmVolume()
        return "failed"
      }
      val afd = appContext.resources.openRawResourceFd(resId) ?: run {
        restoreAlarmVolume()
        return "failed"
      }
      val player = MediaPlayer()
      mediaPlayer = player
      try {
        player.setAudioAttributes(attrs)
        player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
      } finally {
        afd.close()
      }
      player.isLooping = true
      player.prepare()
      player.start()
      testMode = true
      handler.postDelayed(endTestRunnable, durationMs.coerceIn(500L, 10_000L))
      val lido = am.getStreamVolume(AudioManager.STREAM_ALARM)
      val nm = appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      val mudo = nm?.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_NONE
      Log.i(LOG_TAG, "teste da sirene TOCANDO volumeAlarme=$lido/$max (pedido $alvo) silencioTotal=$mudo duracaoMs=$durationMs")
      if (mudo) "silenced" else "playing"
    } catch (e: Exception) {
      Log.e(LOG_TAG, "teste da sirene FALHOU: " + e.javaClass.simpleName)
      endTestLocked(restoreVolume = true)
      "failed"
    }
  }

  @Synchronized
  private fun endTest(motivo: String) {
    if (!testMode) return
    endTestLocked(restoreVolume = true)
    Log.i(LOG_TAG, "teste da sirene encerrado ($motivo)")
  }

  /** Encerra o teste. `restoreVolume=false` quando a sirene REAL esta
   *  assumindo: o volume original continua salvo em disco e sera devolvido
   *  quando ela parar. */
  private fun endTestLocked(restoreVolume: Boolean) {
    handler.removeCallbacks(endTestRunnable)
    testMode = false
    mediaPlayer?.let {
      try { it.stop() } catch (e: Exception) { /* ignore */ }
      try { it.release() } catch (e: Exception) { /* ignore */ }
    }
    mediaPlayer = null
    if (restoreVolume) restoreAlarmVolume()
  }

  /**
   * Arms the siren to start after `delayMs` — the anti-theft grace window
   * ("false alarm? cancel") without which a dropped phone screams.
   *
   * The delay lives HERE, natively, and not in the JS component that draws
   * the countdown, for the same reason the volume reassertion does: the
   * screen is locked immediately when snatch detection fires, which
   * backgrounds the Activity, and the OS can pause RN's JS timers (already
   * confirmed on this project, 2026-09-12). A JS-owned countdown could
   * therefore FREEZE while the phone is being carried away — the alarm would
   * simply never fire. This Handler runs on the process main looper, which
   * keeps ticking while the Activity is backgrounded.
   *
   * Returns true when the siren is ARMED (or already audible), not that it is
   * playing — unlike start(). Cancel with stop().
   */
  @Synchronized
  fun startDelayed(context: Context, delayMs: Long): Boolean {
    val appContext = context.applicationContext
    lastContext = appContext
    // O antifurto assume o player: um toque da familia em curso deixa de ser
    // "dono" dele (ver ringMode) e o fim por tempo dele nao pode calar o alarme.
    ringMode = false
    // Um teste em andamento NAO pode fazer a sirene real achar que ja toca
    // (playerIsPlaying) e ficar no volume reduzido: o disparo real assume.
    if (testMode) endTestLocked(restoreVolume = false)
    if (playerIsPlaying()) return true
    cancelPendingStart()
    if (delayMs <= 0L) return start(appContext)
    val runnable = Runnable {
      val tocou = start(appContext)
      Log.i(LOG_TAG, "disparo atrasado executou: tocando=$tocou")
    }
    pendingStart = runnable
    handler.postDelayed(runnable, delayMs)
    return true
  }

  @Synchronized
  private fun cancelPendingStart() {
    pendingStart?.let { handler.removeCallbacks(it) }
    pendingStart = null
  }

  /**
   * Prepares and starts the siren SYNCHRONOUSLY. Returns true only once
   * `MediaPlayer.start()` has actually been called — a caller that gets
   * `true` back knows the siren is audible, not merely "requested".
   *
   * Idempotent: calling this while already playing just returns true without
   * restarting the sound (avoids an audible stutter if invoked twice).
   */
  @Synchronized
  fun start(context: Context): Boolean {
    // Disparo do antifurto: assume o player (ver ringMode).
    ringMode = false
    // Um disparo novo comeca com o orcamento de reinicios zerado.
    reassertLogged = 0
    restartTimes.clear()
    restartLimitLogged = false
    return startLocked(context, restart = false)
  }

  /**
   * "Sinal Alto": toca o MESMO asset no MESMO STREAM_ALARM (que o silencioso e o
   * Nao perturbe comum nao mudam), no volume maximo, mas SEM brigar com o botao
   * de volume (ver ringMode). O fim (por tempo ou "Parar") e de AppBlockRing.
   * Resultado, para o JS/log dizerem o que de fato aconteceu:
   *  - "playing": tocando.
   *  - "silenced": tocando, mas o aparelho esta em silencio TOTAL (interruption
   *    filter NONE) -- nesse modo nem alarme se ouve.
   *  - "busy": ja ha um alarme do antifurto tocando/agendado; nao mexe nele.
   *  - "failed": nao conseguiu tocar (o logcat diz por que).
   */
  @Synchronized
  fun startRing(context: Context): String {
    val appContext = context.applicationContext
    if ((wanted && !ringMode) || pendingStart != null) return "busy"
    reassertLogged = 0
    restartTimes.clear()
    restartLimitLogged = false
    if (wanted && ringMode && playerIsPlaying()) return ringResult(appContext) // novo toque durante um toque
    ringMode = true
    val ok = startLocked(appContext, restart = false)
    if (!ok) {
      ringMode = false
      return "failed"
    }
    return ringResult(appContext)
  }

  private fun ringResult(context: Context): String {
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    val mudo = nm?.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_NONE
    return if (mudo) "silenced" else "playing"
  }

  /** `restart=true`: religando um player que morreu com a sirene ainda
   *  desejada. Diferencas: nao devolve o volume do dono entre uma tentativa e
   *  outra (ele esta no maximo por NOSSA causa e o original continua salvo), e
   *  uma falha NAO derruba o laco -- a proxima tentativa vem no tick. */
  @Synchronized
  private fun startLocked(context: Context, restart: Boolean): Boolean {
    val appContext = context.applicationContext
    lastContext = appContext
    if (testMode) endTestLocked(restoreVolume = false)
    if (playerIsPlaying()) return true
    stopInternal(restoreVolume = false)
    return try {
      val am = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return false
      maxAlarmVolume = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
      // A5: guarda o volume do dono ANTES de mexer, em disco (o processo pode
      // morrer com a sirene tocando). So grava se nao houver um salvo -- ver
      // AppBlockPrefs.saveSirenPrevVolumeIfAbsent.
      val atual = am.getStreamVolume(AudioManager.STREAM_ALARM)
      if (AppBlockPrefs.saveSirenPrevVolumeIfAbsent(appContext, atual)) {
        Log.i(LOG_TAG, "volume de alarme do dono salvo: $atual/$maxAlarmVolume")
      }
      try {
        am.setStreamVolume(AudioManager.STREAM_ALARM, maxAlarmVolume, 0)
      } catch (e: Exception) {
        // A refused volume change (DND/policy quirks on some OEMs) must not take
        // the whole siren down with it: play at whatever the alarm volume is.
        Log.w(LOG_TAG, "setStreamVolume recusado: " + e.javaClass.simpleName + " -- tocando no volume atual")
      }

      val attrs = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      requestAudioFocus(am, attrs)

      val resId = appContext.resources.getIdentifier("siren", "raw", appContext.packageName)
      if (resId == 0) {
        Log.e(LOG_TAG, "recurso raw/siren AUSENTE deste APK -- sirene impossivel")
        // O volume ja foi posto no maximo acima: devolver, senao este return
        // deixaria o despertador do dono no talo sem sirene nenhuma (A5).
        stopInternal(restoreVolume = !restart)
        return false
      }
      val afd = appContext.resources.openRawResourceFd(resId)
      if (afd == null) {
        Log.e(LOG_TAG, "openRawResourceFd devolveu null -- sirene impossivel")
        stopInternal(restoreVolume = !restart)
        return false
      }
      val player = MediaPlayer()
      // Publicado ja: se setDataSource/prepare lancarem, o stopInternal() do
      // catch abaixo precisa enxergar este player para libera-lo (antes ele
      // vazava, porque so era atribuido depois do start()).
      mediaPlayer = player
      try {
        player.setAudioAttributes(attrs)
        player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
      } finally {
        afd.close()
      }
      player.isLooping = true
      player.setVolume(1f, 1f)
      // A4: chamada recebida, perda de foco ou morte do mediaserver chegam
      // como onError. Sem listener o player ficava inutilizavel e o laco de
      // volume seguia girando sem som. Devolve true ("tratado") para o
      // MediaPlayer nao disparar onCompletion; o tratamento real roda na main
      // thread, fora do callback do mediaserver.
      player.setOnErrorListener { mp, what, extra ->
        handler.post { onPlayerError(mp, what, extra) }
        true
      }
      // SYNCHRONOUS on purpose — see the class doc. Blocks briefly (local
      // bundled asset, ~176KB) instead of racing an async "prepared"
      // callback against the screen-lock timer.
      player.prepare()
      player.start()
      mediaPlayer = player
      wanted = true
      handler.post(reassertVolume)
      Log.i(LOG_TAG, "sirene TOCANDO (volume de alarme no maximo=$maxAlarmVolume)")
      logAudioState(am, appContext)
      true
    } catch (e: Exception) {
      // Nao logar a mensagem crua: ela pode trazer caminho de arquivo. O nome
      // da excecao ja diz o suficiente para diagnosticar.
      Log.e(LOG_TAG, "sirene FALHOU ao iniciar: " + e.javaClass.simpleName)
      // Em reinicio, a falha nao pode matar o laco nem devolver o volume: a
      // sirene continua desejada e o proximo tick tenta de novo (com teto).
      stopInternal(restoreVolume = !restart)
      false
    }
  }

  /**
   * A3 (diagnostico): loga o estado REAL do audio logo apos a sirene subir --
   * o volume que o aparelho aceitou e o filtro de interrupcao (Nao perturbe).
   * setStreamVolume era engolido em silencio, entao "tocando" nao provava que
   * se ouve. Nada aqui altera comportamento; so mede.
   */
  private fun logAudioState(am: AudioManager, context: Context) {
    try {
      val vol = am.getStreamVolume(AudioManager.STREAM_ALARM)
      val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
      val filtro = when (nm?.currentInterruptionFilter) {
        NotificationManager.INTERRUPTION_FILTER_ALL -> "ALL"
        NotificationManager.INTERRUPTION_FILTER_PRIORITY -> "PRIORITY"
        NotificationManager.INTERRUPTION_FILTER_ALARMS -> "ALARMS"
        NotificationManager.INTERRUPTION_FILTER_NONE -> "NONE(silencio total: ate alarme e mudo)"
        NotificationManager.INTERRUPTION_FILTER_UNKNOWN -> "UNKNOWN"
        null -> "indisponivel"
        else -> "outro"
      }
      val msg = "audio apos iniciar: volumeAlarme=$vol/$max interruptionFilter=$filtro"
      if (vol < max || nm?.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_NONE) {
        Log.w(LOG_TAG, "$msg -- sirene pode estar inaudivel")
      } else {
        Log.i(LOG_TAG, msg)
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "diagnostico de audio falhou: " + e.javaClass.simpleName)
    }
  }

  /** A4: tratamento do onError, ja na main thread. Ignora erro de um player
   *  que nao e mais o atual (aposentado por um reinicio anterior). */
  @Synchronized
  private fun onPlayerError(failed: MediaPlayer, what: Int, extra: Int) {
    if (mediaPlayer !== failed) return
    Log.w(LOG_TAG, "MediaPlayer onError what=$what extra=$extra")
    if (wanted) tryRestart("onError what=$what extra=$extra")
  }

  /**
   * A4: religa o player com a sirene desejada. Teto de MAX_RESTARTS em
   * RESTART_WINDOW_MS; passou disso, so loga (uma vez) e espera a janela
   * deslizar -- o tick seguinte tenta de novo. Cada tentativa e logada com o
   * RESULTADO.
   */
  @Synchronized
  private fun tryRestart(motivo: String) {
    val context = lastContext ?: return
    if (!wanted) return
    val agora = SystemClock.elapsedRealtime()
    while (restartTimes.isNotEmpty() && agora - restartTimes.first() > RESTART_WINDOW_MS) {
      restartTimes.removeFirst()
    }
    if (restartTimes.size >= MAX_RESTARTS) {
      if (!restartLimitLogged) {
        restartLimitLogged = true
        Log.e(
          LOG_TAG,
          "sirene: limite de $MAX_RESTARTS reinicios em ${RESTART_WINDOW_MS / 1000}s atingido " +
            "($motivo) -- aguardando a janela para tentar de novo",
        )
      }
      return
    }
    restartTimes.addLast(agora)
    val ok = startLocked(context, restart = true)
    // startLocked falho (restart) aposentou o player mas a sirene segue desejada.
    wanted = true
    if (ok) {
      restartLimitLogged = false
      Log.w(LOG_TAG, "sirene REINICIADA ($motivo) tentativa=${restartTimes.size}/$MAX_RESTARTS -- tocando")
    } else {
      Log.e(LOG_TAG, "sirene reinicio FALHOU ($motivo) tentativa=${restartTimes.size}/$MAX_RESTARTS")
      // start falho nao reposta o laco; garante que o tick continue.
      handler.removeCallbacks(reassertVolume)
      handler.postDelayed(reassertVolume, REASSERT_INTERVAL_MS)
    }
  }

  fun isPlaying(): Boolean = playerIsPlaying()

  /** MediaPlayer.isPlaying lanca IllegalStateException num player em estado
   *  de erro -- exatamente o caso que o A4 trata -- entao nunca chamar cru. */
  private fun playerIsPlaying(): Boolean = try {
    mediaPlayer?.isPlaying == true
  } catch (e: Exception) {
    false
  }

  /** A5: devolve o volume de alarme que o dono tinha antes da sirene. Le do
   *  disco (nao de memoria): o processo pode ter morrido e voltado. Limpa o
   *  valor salvo de qualquer jeito -- um valor velho restaurado numa sirene
   *  futura seria pior que nao restaurar. */
  private fun restoreAlarmVolume() {
    val context = lastContext ?: return
    val prev = AppBlockPrefs.sirenPrevVolume(context)
    if (prev < 0) return
    try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      am.setStreamVolume(AudioManager.STREAM_ALARM, prev, 0)
      val lido = am.getStreamVolume(AudioManager.STREAM_ALARM)
      Log.i(LOG_TAG, "volume de alarme do dono restaurado: pedido=$prev lido=$lido")
    } catch (e: Exception) {
      Log.w(LOG_TAG, "restaurar volume de alarme ($prev) FALHOU: " + e.javaClass.simpleName)
    } finally {
      AppBlockPrefs.clearSirenPrevVolume(context)
    }
  }

  /** `context` opcional: se o processo morreu e ressuscitou so por causa do
   *  service, `lastContext` esta nulo e sem ele nao ha como restaurar o
   *  volume do dono (A5). */
  @Synchronized
  fun stop(context: Context? = null) {
    if (context != null) lastContext = context.applicationContext
    // So o stop PUBLICO tira o modo toque: stopInternal tambem roda no meio de
    // um reinicio do player (startLocked), e ai o modo tem que sobreviver.
    ringMode = false
    stopInternal(restoreVolume = true)
  }

  private fun stopInternal(restoreVolume: Boolean) {
    // Cancela tambem um disparo AGENDADO que ainda nao aconteceu: cancelar o
    // alarme durante a janela de arrependimento chega aqui, e sem isto a
    // sirene tocaria assim mesmo quando o prazo vencesse.
    cancelPendingStart()
    wanted = false
    testMode = false
    handler.removeCallbacks(endTestRunnable)
    handler.removeCallbacks(reassertVolume)
    mediaPlayer?.let {
      try {
        it.setOnErrorListener(null)
      } catch (e: Exception) {
        // ignore
      }
      try {
        it.stop()
      } catch (e: Exception) {
        // already stopped/released
      }
      try {
        it.release()
      } catch (e: Exception) {
        // ignore
      }
    }
    mediaPlayer = null
    if (restoreVolume) restoreAlarmVolume()
    try {
      val context = lastContext
      val am = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      val afr = audioFocusRequest
      if (am != null && Build.VERSION.SDK_INT >= 26 && afr != null) {
        am.abandonAudioFocusRequest(afr)
      }
    } catch (e: Exception) {
      // ignore
    }
    audioFocusRequest = null
  }

  private fun requestAudioFocus(am: AudioManager, attrs: AudioAttributes) {
    try {
      if (Build.VERSION.SDK_INT >= 26) {
        val afr = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(attrs)
          .setAcceptsDelayedFocusGain(false)
          .build()
        audioFocusRequest = afr
        am.requestAudioFocus(afr)
      } else {
        @Suppress("DEPRECATION")
        am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN)
      }
    } catch (e: Exception) {
      // Best-effort: STREAM_ALARM plays even without focus (it's the one
      // stream designed to cut through), this just stops it from also
      // ducking/pausing whatever else might be playing.
    }
  }
}
