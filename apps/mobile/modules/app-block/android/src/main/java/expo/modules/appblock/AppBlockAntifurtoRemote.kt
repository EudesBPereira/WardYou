package expo.modules.appblock

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.net.ConnectivityManager
import android.net.Network
import android.location.LocationListener
import android.location.LocationManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * SOS do antifurto enviado PELO PROPRIO SERVICO NATIVO, sem depender do JS.
 *
 * Achado de auditoria: no disparo, AppBlockAntifurtoService tocava a sirene,
 * postava uma full-screen intent e travava a tela; o SOS a familia so saia
 * quando o JS montava (antifurto-triggered.tsx). Com o telefone arrancado EM USO
 * (desbloqueado) a FSI vira heads-up e o start em segundo plano e barrado -- o
 * SOS nunca saia. Agora o servico manda direto, com um token proprio do
 * antifurto (AppBlockPrefs.antifurtoRemote, entregue pelo JS via
 * AppBlockModule.setAntifurtoRemote).
 *
 * Uma instancia por servico; start() e idempotente enquanto a sessao esta
 * ativa (o servidor tambem deduplica por usuario). Tudo roda numa HandlerThread
 * propria -- NUNCA na main. stop() (onDestroy do servico) derruba tudo.
 *
 * LOCALIZACAO EM SEGUNDO PLANO -- limite do Android, nao contornavel aqui:
 * o servico declara foregroundServiceType="specialUse" (nao "location"), e o
 * manifest nao pode mudar nesta entrega. No Android 10+ um app em segundo plano
 * so recebe posicao com ACCESS_BACKGROUND_LOCATION concedida ("Permitir o
 * tempo todo"); no Android 14 um FGS que nao e do tipo location tambem nao
 * conta como "em uso" para a permissao so-em-uso. O manifest final do app TEM
 * ACCESS_BACKGROUND_LOCATION (expo-location, isAndroidBackgroundLocationEnabled),
 * mas ela e concedida em runtime pelo usuario. Sem ela, getLastKnownLocation
 * devolve null e requestLocationUpdates nao entrega nada, em silencio. Por isso
 * checamos e LOGAMOS o motivo ("posicao continua indisponivel: ...") em vez de
 * fingir que funciona. O SOS em si NAO depende de posicao: o primeiro POST sai
 * sem coordenadas se nao houver fix recente.
 */
class AppBlockAntifurtoRemote(private val context: Context) {
  companion object {
    private const val TAG = AppBlockAntifurtoService.LOG_TAG
    private const val HTTP_TIMEOUT_MS = 8_000
    /** Instantes (desde o disparo) das tentativas RAPIDAS do POST /trigger. */
    private val ATTEMPT_AT_MS = longArrayOf(0L, 3_000L, 10_000L, 30_000L)
    /** Depois das rapidas, uma tentativa por minuto ate o fim da sessao (30 min).
     *  Ate 2026-12-07 o SOS DESISTIA apos 40s: medido no aparelho, um disparo
     *  sem rede (metro, garagem, ladrao que corta o dados) deixou a familia sem
     *  aviso -- e o caminho JS tambem nao sai sem rede. */
    private const val LATE_RETRY_MS = 60_000L
    /** Rede voltou: espera um pouco (DNS/rota) e tenta ja, sem esperar o minuto. */
    private const val NETWORK_BACK_DELAY_MS = 1_500L
    private const val MAX_FIX_AGE_MS = 5 * 60_000L
    private const val LOCATION_INTERVAL_MS = 20_000L
    private const val SESSION_MS = 30 * 60_000L
    /** Wakelock enquanto o SOS AINDA NAO SAIU (a CPU pode estar suspensa no
     *  caminho wake-up do detector, e o Handler nao anda com a CPU dormindo).
     *  Solto assim que o servidor confirma; o teto e a propria sessao. So existe
     *  depois de um disparo, entao o custo de bateria e de um evento raro. */
    private const val TRIGGER_WAKELOCK_MS = SESSION_MS
    private const val NO_FIX_WARN_MS = 90_000L
  }

  private class HttpResult(val code: Int, val body: String)

  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  @Volatile private var stopped = true
  private var wakeLock: PowerManager.WakeLock? = null

  // Estado abaixo: so toca na thread de fundo (exceto stop()).
  private var cfg: AppBlockPrefs.AntifurtoRemote? = null
  private var sosId: String? = null
  private var sessionStartAt = 0L
  private var lastFixDeliveredAt = 0L
  private var lastSentFixTime = 0L
  private var pending: Location? = null
  private var sentCount = 0
  private var warnedNoPosition = false
  private var attemptCount = 0
  private var triggerAtMs = 0L
  private var retryRunnable: Runnable? = null
  private var netCallback: ConnectivityManager.NetworkCallback? = null

  @Synchronized
  fun start(atMs: Long) {
    if (!stopped) {
      Log.i(TAG, "SOS nativo ja em andamento -- novo disparo ignorado (servidor deduplica)")
      return
    }
    val c = AppBlockPrefs.antifurtoRemote(context)
    if (c == null) {
      Log.w(TAG, "SOS nativo indisponivel: sem token (setAntifurtoRemote nunca chamado) -- fica o caminho JS")
      return
    }
    if (c.expiresAtMs <= System.currentTimeMillis()) {
      Log.w(TAG, "SOS nativo indisponivel: sem token (expirado) -- fica o caminho JS")
      return
    }
    if (!c.baseUrl.startsWith("https://") && !c.baseUrl.startsWith("http://")) {
      Log.w(TAG, "SOS nativo indisponivel: baseUrl invalida")
      return
    }
    cfg = c
    sosId = null
    pending = null
    sentCount = 0
    lastSentFixTime = 0L
    warnedNoPosition = false
    sessionStartAt = SystemClock.elapsedRealtime()
    lastFixDeliveredAt = sessionStartAt
    val t = HandlerThread("wardyou-antifurto-sos").also { it.start() }
    thread = t
    handler = Handler(t.looper)
    stopped = false
    acquireWakeLock()
    attemptCount = 0
    triggerAtMs = atMs
    registerNetworkCallback()
    attemptTrigger(atMs, 0)
    // Teto da sessao inteira (posicao continua), contado do disparo.
    handler?.postDelayed({ endSession("janela de ${SESSION_MS / 60_000} min esgotada") }, SESSION_MS)
  }

  /** Chamado no onDestroy do servico (desarme / stopService / fim do processo). */
  @Synchronized
  fun stop() {
    if (stopped && thread == null) return
    val wasRunning = !stopped
    stopped = true
    shutdown()
    if (wasRunning) Log.i(TAG, "SOS nativo encerrado (servico destruido/desarmado)")
  }

  /** Fim de sessao iniciado de dentro da thread de fundo. */
  private fun endSession(reason: String) {
    synchronized(this) {
      if (stopped) return
      stopped = true
      Log.i(TAG, "SOS nativo: sessao encerrada ($reason) sosId=${if (sosId != null) "ok" else "nenhum"} posicoes=$sentCount")
      shutdown()
    }
  }

  private fun shutdown() {
    unregisterNetworkCallback()
    retryRunnable = null
    handler?.removeCallbacksAndMessages(null)
    removeListeners()
    releaseWakeLock()
    thread?.quit()
    thread = null
    handler = null
  }

  // ---------------------------------------------------------------- trigger

  private fun attemptTrigger(atMs: Long, attempt: Int) {
    val h = handler ?: return
    h.post {
      if (stopped) return@post
      // Ja enviado (um retry agendado e a volta da rede podem chegar juntos).
      if (sosId != null) return@post
      val c = cfg ?: return@post
      retryRunnable?.let { h.removeCallbacks(it) }
      retryRunnable = null
      attemptCount++
      val loc = bestLastKnown()
      val body = JSONObject().put("at", atMs)
      if (loc != null) {
        body.put("latitude", loc.latitude).put("longitude", loc.longitude)
        if (loc.hasAccuracy()) body.put("accuracy", loc.accuracy.toDouble())
        lastSentFixTime = loc.time
      }
      val battery = batteryLevel()
      if (battery != null) body.put("batteryLevel", battery)
      val posDesc = if (loc != null) describe(loc) else "sem posicao recente"

      val r = http(c, "/api/v1/sos/antifurto/trigger", body)
      val code = r?.code ?: -1
      when {
        code == 200 || code == 201 -> {
          val id = try { JSONObject(r!!.body).optString("sosId", "") } catch (e: Exception) { "" }
          val dedup = code == 200
          if (id.isEmpty()) {
            Log.w(TAG, "SOS nativo: resposta $code sem sosId -- posicao continua nao sera enviada")
            endSession("resposta sem sosId")
            return@post
          }
          sosId = id
          val atrasoS = (SystemClock.elapsedRealtime() - sessionStartAt) / 1000
          Log.i(TAG, "SOS nativo ENVIADO ($code${if (dedup) " deduplicado" else ""}) tentativa=$attemptCount apos ${atrasoS}s $posDesc")
          unregisterNetworkCallback()
          releaseWakeLock()
          startLocationUpdates(loc != null)
        }
        code == 401 -> {
          Log.w(TAG, "SOS nativo: token antifurto recusado (expirado?) -- fica o caminho JS")
          endSession("401")
        }
        code in 400..499 && code != 429 -> {
          Log.w(TAG, "SOS nativo: servidor recusou o SOS ($code) -- nao tenta de novo")
          endSession("recusado $code")
        }
        else -> {
          // Erro de rede (code -1), 5xx ou 429: tenta de novo. Nunca desiste
          // antes do fim da sessao (o teto de SESSION_MS encerra tudo).
          val next = attempt + 1
          val wait = if (next < ATTEMPT_AT_MS.size) ATTEMPT_AT_MS[next] - ATTEMPT_AT_MS[attempt] else LATE_RETRY_MS
          val restanteMs = SESSION_MS - (SystemClock.elapsedRealtime() - sessionStartAt)
          if (wait >= restanteMs) {
            Log.e(TAG, "SOS nativo FALHOU: $attemptCount tentativas em ${SESSION_MS / 60_000} min (ultimo=${if (code < 0) "rede" else code}) -- fica o caminho JS")
            endSession("tentativas esgotadas")
          } else {
            Log.w(TAG, "SOS nativo: falha ${if (code < 0) "de rede" else code} tentativa=$attemptCount -- nova em ${wait / 1000}s (ou assim que a rede voltar)")
            val r2 = Runnable { attemptTrigger(atMs, next) }
            retryRunnable = r2
            h.postDelayed(r2, wait)
          }
        }
      }
    }
  }

  // --------------------------------------------------------------- location

  private fun hasFine() = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
  private fun hasCoarse() = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
  private fun hasBackground(): Boolean =
    Build.VERSION.SDK_INT < 29 ||
      context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED

  private fun providers(): List<String> {
    val list = arrayListOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
    if (Build.VERSION.SDK_INT >= 31) list.add(LocationManager.FUSED_PROVIDER)
    return list
  }

  /** Motivo pelo qual posicao em segundo plano nao funciona agora, ou null. */
  private fun positionBlockedReason(): String? = when {
    !hasFine() && !hasCoarse() -> "permissao de localizacao nao concedida"
    !hasBackground() -> "ACCESS_BACKGROUND_LOCATION nao concedida (servico specialUse nao conta como primeiro plano de localizacao)"
    else -> null
  }

  /** Melhor ultima posicao conhecida (GPS/NETWORK/FUSED) com idade <= 5 min. Nao espera fix novo. */
  private fun bestLastKnown(): Location? {
    if (!hasFine() && !hasCoarse()) return null
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
    val nowNs = SystemClock.elapsedRealtimeNanos()
    var best: Location? = null
    for (p in providers()) {
      val l = try {
        lm.getLastKnownLocation(p)
      } catch (e: Exception) {
        null // SecurityException (permissao/segundo plano) ou provider inexistente
      } ?: continue
      val ageMs = (nowNs - l.elapsedRealtimeNanos) / 1_000_000L
      if (ageMs > MAX_FIX_AGE_MS) continue
      val b = best
      // Mais recente primeiro; empate de idade, a de menor erro.
      if (b == null || l.elapsedRealtimeNanos > b.elapsedRealtimeNanos ||
        (l.elapsedRealtimeNanos == b.elapsedRealtimeNanos && l.hasAccuracy() && (!b.hasAccuracy() || l.accuracy < b.accuracy))
      ) best = l
    }
    return best
  }

  private val listener = object : LocationListener {
    override fun onLocationChanged(location: Location) {
      lastFixDeliveredAt = SystemClock.elapsedRealtime()
      pending = location
    }
    @Deprecated("API < 30")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  private fun startLocationUpdates(triggerHadPosition: Boolean) {
    val h = handler ?: return
    val blocked = positionBlockedReason()
    if (blocked != null) {
      // Nao muda o manifest; faz so o que e permitido (last-known periodico, que
      // tambem vai devolver null enquanto isso valer) e diz o porque no log.
      Log.w(TAG, "posicao continua indisponivel: $blocked")
      warnedNoPosition = true
    }
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    var registered = 0
    if (lm != null && (hasFine() || hasCoarse())) {
      val looper = thread?.looper
      for (p in providers()) {
        try {
          if (!lm.isProviderEnabled(p)) continue
          lm.requestLocationUpdates(p, LOCATION_INTERVAL_MS, 0f, listener, looper)
          registered++
        } catch (e: Exception) {
          Log.w(TAG, "posicao: provider $p recusou updates (${e.javaClass.simpleName})")
        }
      }
    }
    Log.i(TAG, "posicao continua: providers registrados=$registered intervalo=${LOCATION_INTERVAL_MS / 1000}s")
    // Primeiro envio quase imediato se o POST /trigger saiu sem posicao; senao
    // espera o intervalo (o servidor limita /location a 1 a cada 10s).
    h.postDelayed(tick, if (triggerHadPosition) LOCATION_INTERVAL_MS else 2_000L)
  }

  private val tick = object : Runnable {
    override fun run() {
      if (stopped) return
      try {
        sendLatestPosition()
      } catch (e: Exception) {
        Log.w(TAG, "posicao: tick falhou ${e.javaClass.simpleName}")
      }
      if (!stopped) handler?.postDelayed(this, LOCATION_INTERVAL_MS)
    }
  }

  /** No maximo 1 envio por tick (20s): a mais nova entre a pendente e o last-known. */
  private fun sendLatestPosition() {
    val c = cfg ?: return
    val id = sosId ?: return
    var loc = pending
    pending = null
    val fallback = bestLastKnown()
    if (fallback != null && (loc == null || fallback.time > loc.time)) loc = fallback
    if (loc == null || loc.time <= lastSentFixTime) {
      val semFixMs = SystemClock.elapsedRealtime() - lastFixDeliveredAt
      if (!warnedNoPosition && semFixMs > NO_FIX_WARN_MS) {
        warnedNoPosition = true
        Log.w(TAG, "posicao continua indisponivel: ${positionBlockedReason() ?: "nenhum fix novo em ${semFixMs / 1000}s (GPS/rede sem sinal ou localizacao desligada)"}")
      }
      return
    }
    val body = JSONObject()
      .put("sosId", id)
      .put("latitude", loc.latitude)
      .put("longitude", loc.longitude)
      .put("at", if (loc.time > 0) loc.time else System.currentTimeMillis())
    if (loc.hasAccuracy()) body.put("accuracy", loc.accuracy.toDouble())
    val r = http(c, "/api/v1/sos/antifurto/location", body)
    val code = r?.code ?: -1
    when {
      code in 200..299 -> {
        lastSentFixTime = loc.time
        sentCount++
        warnedNoPosition = false
        Log.i(TAG, "posicao enviada ($code) #$sentCount ${describe(loc)}")
      }
      code == 401 -> {
        Log.w(TAG, "posicao: token antifurto recusado (expirado?) -- parando envio")
        endSession("401")
      }
      code == 404 || code == 409 -> {
        Log.w(TAG, "posicao: SOS $code (invalido/fechado) -- parando envio")
        endSession(code.toString())
      }
      code == 429 -> Log.w(TAG, "posicao: 429 (limite do servidor) -- tenta no proximo ciclo")
      else -> Log.w(TAG, "posicao: falha ${if (code < 0) "de rede" else code} -- tenta no proximo ciclo")
    }
  }

  // ---------------------------------------------------------------- network

  /** Enquanto o SOS nao saiu, a volta da rede dispara uma tentativa imediata --
   *  sem isto, no pior caso, o aviso a familia esperaria ate 1 min a mais. */
  private fun registerNetworkCallback() {
    val h = handler ?: return
    val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    val cb = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        h.post {
          if (stopped || sosId != null) return@post
          Log.i(TAG, "SOS nativo: rede disponivel -- tentando agora")
          retryRunnable?.let { h.removeCallbacks(it) }
          val r = Runnable { attemptTrigger(triggerAtMs, ATTEMPT_AT_MS.size) }
          retryRunnable = r
          h.postDelayed(r, NETWORK_BACK_DELAY_MS)
        }
      }
    }
    try {
      if (Build.VERSION.SDK_INT >= 26) cm.registerDefaultNetworkCallback(cb, h)
      else cm.registerDefaultNetworkCallback(cb)
      netCallback = cb
    } catch (e: Exception) {
      Log.w(TAG, "SOS nativo: callback de rede indisponivel ${e.javaClass.simpleName} -- fica so o retry por tempo")
    }
  }

  private fun unregisterNetworkCallback() {
    val cb = netCallback ?: return
    netCallback = null
    try {
      val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      cm?.unregisterNetworkCallback(cb)
    } catch (e: Exception) {
      // ignore
    }
  }

  private fun removeListeners() {
    try {
      val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
      lm?.removeUpdates(listener)
    } catch (e: Exception) {
      // ignore
    }
  }

  // ------------------------------------------------------------------ utils

  /** Descricao sem coordenadas: so idade e precisao. */
  private fun describe(l: Location): String {
    val ageS = (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000_000L
    val acc = if (l.hasAccuracy()) "${l.accuracy.toInt()}m" else "?"
    return "posicao com idade ${ageS}s precisao $acc"
  }

  private fun batteryLevel(): Int? = try {
    val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
    val v = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    if (v != null && v in 0..100) v else null
  } catch (e: Exception) {
    null
  }

  private fun acquireWakeLock() {
    try {
      val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val l = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wardyou:antifurto-sos")
      l?.setReferenceCounted(false)
      l?.acquire(TRIGGER_WAKELOCK_MS)
      wakeLock = l
    } catch (e: Exception) {
      Log.w(TAG, "SOS nativo: wakelock indisponivel ${e.javaClass.simpleName}")
    }
  }

  private fun releaseWakeLock() {
    try {
      wakeLock?.let { if (it.isHeld) it.release() }
    } catch (e: Exception) {
      // ignore
    }
    wakeLock = null
  }

  /** POST JSON. null = erro de rede/timeout. Nunca loga token nem corpo. */
  private fun http(c: AppBlockPrefs.AntifurtoRemote, path: String, body: JSONObject): HttpResult? {
    var conn: HttpURLConnection? = null
    return try {
      conn = (URL(c.baseUrl + path).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = HTTP_TIMEOUT_MS
        readTimeout = HTTP_TIMEOUT_MS
        doOutput = true
        setRequestProperty("Authorization", "Bearer ${c.token}")
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
        setRequestProperty("Accept", "application/json")
      }
      conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
      val code = conn.responseCode
      val stream = if (code in 200..399) conn.inputStream else conn.errorStream
      val text = try {
        stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText().take(4096) } ?: ""
      } catch (e: Exception) {
        ""
      }
      HttpResult(code, text)
    } catch (e: Exception) {
      Log.w(TAG, "SOS nativo: ${path.substringAfterLast('/')} sem resposta (${e.javaClass.simpleName})")
      null
    } finally {
      try { conn?.disconnect() } catch (e: Exception) { /* ignore */ }
    }
  }
}
