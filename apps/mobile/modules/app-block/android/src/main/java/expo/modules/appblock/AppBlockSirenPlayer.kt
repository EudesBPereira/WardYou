package expo.modules.appblock

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.util.Log
import android.os.Build
import android.os.Handler
import android.os.Looper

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

  private val reassertVolume = object : Runnable {
    override fun run() {
      val context = lastContext
      if (mediaPlayer == null || context == null) return
      try {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (am != null && am.getStreamVolume(AudioManager.STREAM_ALARM) < maxAlarmVolume) {
          am.setStreamVolume(AudioManager.STREAM_ALARM, maxAlarmVolume, 0)
        }
      } catch (e: Exception) {
        // best-effort — worst case one tick is silently skipped, the next
        // one (300ms later) tries again
      }
      handler.postDelayed(this, REASSERT_INTERVAL_MS)
    }
  }

  /** applicationContext from the last start() — used by the reassert loop,
   *  which has no context of its own once queued on the Handler. */
  @Volatile
  private var lastContext: Context? = null

  /** Pending delayed start (see startDelayed), so stop() can cancel it. */
  private var pendingStart: Runnable? = null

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
    if (mediaPlayer?.isPlaying == true) return true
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
    val appContext = context.applicationContext
    lastContext = appContext
    if (mediaPlayer?.isPlaying == true) return true
    stopInternal()
    return try {
      val am = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return false
      maxAlarmVolume = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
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
        return false
      }
      val afd = appContext.resources.openRawResourceFd(resId) ?: return false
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
      // SYNCHRONOUS on purpose — see the class doc. Blocks briefly (local
      // bundled asset, ~176KB) instead of racing an async "prepared"
      // callback against the screen-lock timer.
      player.prepare()
      player.start()
      mediaPlayer = player
      handler.post(reassertVolume)
      Log.i(LOG_TAG, "sirene TOCANDO (volume de alarme no maximo=$maxAlarmVolume)")
      true
    } catch (e: Exception) {
      // Nao logar a mensagem crua: ela pode trazer caminho de arquivo. O nome
      // da excecao ja diz o suficiente para diagnosticar.
      Log.e(LOG_TAG, "sirene FALHOU ao iniciar: " + e.javaClass.simpleName)
      stopInternal()
      false
    }
  }

  fun isPlaying(): Boolean = mediaPlayer?.isPlaying == true

  @Synchronized
  fun stop() {
    stopInternal()
  }

  private fun stopInternal() {
    // Cancela tambem um disparo AGENDADO que ainda nao aconteceu: cancelar o
    // alarme durante a janela de arrependimento chega aqui, e sem isto a
    // sirene tocaria assim mesmo quando o prazo vencesse.
    cancelPendingStart()
    handler.removeCallbacks(reassertVolume)
    mediaPlayer?.let {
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
