package expo.modules.appblock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log

/**
 * "Sinal Alto": um responsavel toca ESTE aparelho (push de dados de alta
 * prioridade -> tarefa headless -> `AppBlock.startRing`). Orquestra o que o
 * som sozinho nao faz:
 *
 *  - toca pela sirene nativa (AppBlockSirenPlayer.startRing: STREAM_ALARM, que
 *    o silencioso e o Nao perturbe comum nao mudam), SEM a voz/temporizador do
 *    antifurto e sem brigar com o botao de volume;
 *  - mostra uma notificacao heads-up com QUEM esta chamando, com a tela cheia
 *    (canUseFullScreenIntent permitindo) e um botao "Estou bem / Parar";
 *  - para sozinho em `durationMs` (teto de seguranca: 5-60 s) OU no botao.
 *
 * TUDO aqui roda no Looper principal nativo, nao em timer de JS: com a tela
 * apagada e o app fechado o JS pode estar pausado (confirmado em 2026-09-12 no
 * antifurto), e um toque que nao para sozinho e pior que nao tocar.
 *
 * Os textos chegam do JS (idioma do aparelho). Notificacao e foreground service
 * sao a mesma coisa: o service so existe para manter o processo vivo durante os
 * ~30 s; se o Android recusar o foreground (Android 12+ em segundo plano), a
 * mesma notificacao sobe pelo NotificationManager e o som segue tocando.
 */
object AppBlockRing {
  private const val LOG_TAG = "wardyou-ring"
  const val CHANNEL_ID = "wardyou_ring"
  /** Was 4214, the id of the Guard Mode foreground notification: a ring replaced it for good. */
  const val NOTIFICATION_ID = 4216
  const val ACTION_STOP = "com.wardyou.app.RING_STOP"
  private const val MIN_MS = 5_000L
  private const val MAX_MS = 60_000L

  private class Info(
    val ringId: String,
    val title: String,
    val body: String,
    val stopLabel: String,
    val deepLink: String,
    val durationMs: Long,
  )

  private val handler = Handler(Looper.getMainLooper())
  @Volatile
  private var info: Info? = null
  private var timeout: Runnable? = null

  /**
   * Toca. Devolve o resultado do SOM ("playing" | "silenced" | "busy" | "failed"):
   * a notificacao e consequencia, nao resultado. Logado aqui com o resultado.
   */
  @Synchronized
  fun start(
    context: Context,
    ringId: String,
    title: String,
    body: String,
    stopLabel: String,
    deepLink: String,
    durationMs: Long,
  ): String {
    val ctx = context.applicationContext
    val dur = durationMs.coerceIn(MIN_MS, MAX_MS)
    val result = AppBlockSirenPlayer.startRing(ctx)
    if (result == "playing" || result == "silenced") {
      info = Info(ringId, title, body, stopLabel, deepLink, dur)
      scheduleTimeout(ctx, dur)
      // Foreground service (processo vivo) + a notificacao DELE. Se o Android
      // recusar o foreground, sobe a mesma notificacao pelo NotificationManager.
      if (!AppBlockSirenService.startRing(ctx)) notifyDirect(ctx)
    }
    Log.i(LOG_TAG, "toque $ringId resultado=$result duracaoMs=$dur")
    return result
  }

  /** Para o toque SE o player ainda e dele (o antifurto pode ter assumido). */
  @Synchronized
  fun stop(context: Context, reason: String): Boolean {
    val ctx = context.applicationContext
    timeout?.let { handler.removeCallbacks(it) }
    timeout = null
    val ringId = info?.ringId
    info = null
    val mine = AppBlockSirenPlayer.isRingMode()
    if (mine) {
      AppBlockSirenService.stop(ctx)
      AppBlockSirenPlayer.stop(ctx)
    }
    try {
      (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.cancel(NOTIFICATION_ID)
    } catch (e: Exception) {
      // ignore
    }
    if (ringId != null || mine) Log.i(LOG_TAG, "toque ${ringId ?: "?"} encerrado ($reason) somParado=$mine")
    return mine
  }

  fun isRinging(): Boolean = AppBlockSirenPlayer.isRingMode()

  fun currentRingId(): String? = info?.ringId

  private fun scheduleTimeout(ctx: Context, dur: Long) {
    timeout?.let { handler.removeCallbacks(it) }
    val r = Runnable { stop(ctx, "tempo esgotado") }
    timeout = r
    handler.postDelayed(r, dur)
  }

  private fun notifyDirect(ctx: Context) {
    try {
      val n = buildNotification(ctx) ?: return
      (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.notify(NOTIFICATION_ID, n)
      Log.i(LOG_TAG, "foreground recusado: notificacao do toque publicada direto")
    } catch (e: Exception) {
      Log.w(LOG_TAG, "notificacao do toque FALHOU: " + e.javaClass.simpleName)
    }
  }

  /** Chamado pelo service quando o startForeground do toque for recusado. */
  fun notifyFallback(ctx: Context) = notifyDirect(ctx)

  /** Notificacao do toque, ou null se ele ja terminou. Usada como a do foreground service. */
  fun buildNotification(ctx: Context): Notification? {
    val i = info ?: return null
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        AppBlockLang.text(ctx, R.string.app_block_ring_channel),
        // HIGH = heads-up. O som e a sirene nativa; o canal em si fica mudo
        // para nao somar um "ding" por cima, mas vibra.
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        setSound(null, null)
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 600, 250, 600, 250, 800)
        setBypassDnd(true)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setShowBadge(false)
      }
      nm.createNotificationChannel(channel)
    }

    val uri = Uri.parse(i.deepLink)
    val openIntent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(ctx.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val openPi = PendingIntent.getActivity(ctx, 21, openIntent, piFlags)
    val stopIntent = Intent(ctx, AppBlockRingStopReceiver::class.java).apply { action = ACTION_STOP }
    val stopPi = PendingIntent.getBroadcast(ctx, 22, stopIntent, piFlags)

    val iconRes = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName)
      .takeIf { it != 0 } ?: ctx.resources.getIdentifier("ic_launcher", "mipmap", ctx.packageName)

    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, CHANNEL_ID)
    else @Suppress("DEPRECATION") Notification.Builder(ctx)
    builder
      .setContentTitle(i.title)
      .setContentText(i.body)
      .setSmallIcon(iconRes)
      .setCategory(Notification.CATEGORY_CALL)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(openPi)
      .setFullScreenIntent(openPi, true)
    if (Build.VERSION.SDK_INT >= 26) {
      // Some sozinha junto com o som (a notificacao nao pode sobreviver ao toque).
      builder.setTimeoutAfter(i.durationMs + 2_000L)
    } else {
      @Suppress("DEPRECATION")
      builder.setPriority(Notification.PRIORITY_MAX)
    }
    // "Estou bem / Parar" tem que funcionar COM A TELA TRAVADA: a pessoa nao
    // deve ter que destravar para calar um toque. Android 12+ exige declarar.
    if (Build.VERSION.SDK_INT >= 31) {
      val action = Notification.Action.Builder(Icon.createWithResource(ctx, iconRes), i.stopLabel, stopPi)
        .setAuthenticationRequired(false)
        .build()
      builder.addAction(action)
    } else {
      @Suppress("DEPRECATION")
      builder.addAction(iconRes, i.stopLabel, stopPi)
    }
    return builder.build()
  }
}

/** Botao "Estou bem / Parar" da notificacao: para o toque sem abrir o app. */
class AppBlockRingStopReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != AppBlockRing.ACTION_STOP) return
    val ringId = AppBlockRing.currentRingId()
    AppBlockRing.stop(context, "botao Estou bem (notificacao)")
    // The button promises to tell whoever is calling, not only to stop the sound.
    if (ringId != null) AppBlockRequestService.start(context, ringId)
  }
}
