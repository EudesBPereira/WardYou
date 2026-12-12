package expo.modules.appblock

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.location.Location
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.android.gms.tasks.Tasks
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * Alertas de zona SEM o foreground service de localizacao 24 h.
 *
 * POR QUE: a Play removeu "geofencing" da lista de usos aprovados de foreground
 * service (prazo 2027-01-27; docs/store/google-play-readiness.md, R1) e indica a
 * Geofencing API do Play Services como alternativa. Ate aqui o aviso de zona
 * dependia da tarefa de presenca (um FGS `location` que reportava a cada 12 min):
 * o servidor decide dentro/fora comparando posicoes reportadas, entao so
 * "enxergava" a chegada na proxima leitura -- minutos depois, e so enquanto o FGS
 * vivia. Agora o proprio sistema acorda o app na transicao.
 *
 * FLUXO
 *  1. O JS (`useGeofenceSync`) calcula as cercas das zonas desta conta
 *     (`geofencePlan.ts`: DUAS por zona, ver abaixo) e chama `syncGeofences`.
 *  2. Aqui registramos no GeofencingClient com um PendingIntent para
 *     [AppBlockGeofenceReceiver] e guardamos o plano em prefs para re-registrar
 *     apos reboot/atualizacao (o Play Services apaga as cercas nesses casos).
 *  3. Na transicao o receptor (com o app FECHADO) pega uma posicao FRESCA e a
 *     reporta por [report] -- que cai no MESMO `recordLocation` do servidor que o
 *     POST /locations usa. E ele que aplica dentro/fora com histerese e manda o
 *     push de chegada/saida. Nenhuma logica de alerta nova existe aqui.
 *
 * DUAS CERCAS POR ZONA (a razao de existirem): o servidor so marca "entrou" com
 * distancia <= raio e so marca "saiu" com distancia > raio + margem de histerese
 * (`lib/zoneRules.ts`). Uma cerca unica no raio nominal dispararia com a posicao
 * bem na borda -- exatamente onde o servidor ainda diz "dentro" na saida e pode
 * dizer "fora" na entrada, e o alerta se perderia em silencio. Entao a cerca de
 * ENTRADA e um pouco MENOR que o raio e a de SAIDA um pouco MAIOR que raio+margem
 * (calculo em `geofencePlan.ts`, coberto por teste). Ambas sempre existem,
 * mesmo com notifyOnEntry/Exit desligado: o servidor precisa do estado
 * dentro/fora para a transicao seguinte, e ele mesmo filtra quem avisa.
 *
 * AUTENTICACAO: acordando sem JS nao ha access token de 15 min. O nativo recebe
 * um token ESCOPADO de 30 dias (POST /api/v1/locations/geofence-token; aud
 * WardYou.Geofence), que so serve para POST /locations/geofence-report -- mesmo
 * desenho do token do SOS nativo (AppBlockAntifurtoRemote).
 *
 * LOG: tag `wardyou-geofence`. Registra contagens e resultado, NUNCA coordenadas.
 *
 * LIMITES CONHECIDOS (declarados, nao escondidos):
 *  - Dispositivo sem Google Play Services: addGeofences falha e logamos
 *    "indisponivel"; o FGS de presenca segue como unico caminho la.
 *  - Sem rede na hora da transicao: 3 tentativas em ~25 s e desiste (a posicao
 *    ficaria velha demais para alertar); o FGS de presenca cobre o resto.
 *  - O Play Services limita 100 cercas por app e usuario: o plano e cortado em 100.
 */
object AppBlockGeofence {
  const val LOG_TAG = "wardyou-geofence"

  const val ACTION_TRANSITION = "com.wardyou.app.GEOFENCE_TRANSITION"
  private const val REQUEST_CODE = 0x6F31
  const val MAX_FENCES = 100

  // Mesmo arquivo de prefs do resto do modulo (ver AppBlockPrefs.PREFS_NAME, que e
  // privado ao arquivo). So guarda plano de cercas, credencial escopada e o
  // ultimo resultado -- nada de coordenadas do usuario.
  private const val PREFS_NAME = "wardyou_app_block_prefs"
  private const val KEY_PLAN = "geofence_plan_json"
  private const val KEY_REMOTE_URL = "geofence_remote_base_url"
  private const val KEY_REMOTE_TOKEN = "geofence_remote_token"
  private const val KEY_REMOTE_EXPIRES = "geofence_remote_expires_at"
  private const val KEY_LAST_AT = "geofence_last_transition_at"
  private const val KEY_LAST_RESULT = "geofence_last_result"

  private const val NOTIFICATION_RESPONSIVENESS_MS = 60_000
  private const val FIX_TIMEOUT_MS = 10_000L
  private const val LAST_FIX_MAX_AGE_MS = 2 * 60_000L
  private const val HTTP_TIMEOUT_MS = 6_000
  /** Esperas ANTES de cada tentativa do POST: 0, 1,5 s, 4 s. Teto total do receptor < 40 s (limite de broadcast em segundo plano: 60 s). */
  private val ATTEMPT_DELAYS_MS = longArrayOf(0L, 1_500L, 4_000L)
  private const val WAKELOCK_MS = 50_000L

  private fun prefs(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private class Fence(val id: String, val lat: Double, val lng: Double, val radius: Float, val transition: Int)

  // --------------------------------------------------------------------------
  // Credencial escopada
  // --------------------------------------------------------------------------

  fun setRemote(context: Context, baseUrl: String, token: String, expiresAtMs: Long) {
    prefs(context).edit()
      .putString(KEY_REMOTE_URL, baseUrl.trim().trimEnd('/'))
      .putString(KEY_REMOTE_TOKEN, token)
      .putLong(KEY_REMOTE_EXPIRES, expiresAtMs)
      .commit() // sincrono: o processo pode morrer logo depois
  }

  fun clearRemote(context: Context) {
    prefs(context).edit()
      .remove(KEY_REMOTE_URL).remove(KEY_REMOTE_TOKEN).remove(KEY_REMOTE_EXPIRES)
      .commit()
  }

  /** Vencimento (epoch ms) do token gravado; 0 se nao ha. O JS usa para renovar antes de vencer. */
  fun remoteExpiresAt(context: Context): Long {
    val p = prefs(context)
    if (p.getString(KEY_REMOTE_TOKEN, null).isNullOrBlank()) return 0L
    return p.getLong(KEY_REMOTE_EXPIRES, 0L)
  }

  /** Estado para diagnostico/QA, sem dados pessoais: {"fences":N,"tokenExpiresAt":ms,"lastAt":ms,"lastResult":"..."} */
  fun statusJson(context: Context): String {
    val p = prefs(context)
    return JSONObject()
      .put("fences", planFences(p.getString(KEY_PLAN, null)).size)
      .put("tokenExpiresAt", remoteExpiresAt(context))
      .put("lastAt", p.getLong(KEY_LAST_AT, 0L))
      .put("lastResult", p.getString(KEY_LAST_RESULT, "") ?: "")
      .toString()
  }

  // --------------------------------------------------------------------------
  // Registro das cercas
  // --------------------------------------------------------------------------

  /** Plano do JS: [{"id":"<zona>|in","lat":..,"lng":..,"radius":..,"transition":"enter"|"exit"}]. Invalido = ignorado item a item. */
  private fun planFences(json: String?): List<Fence> {
    if (json.isNullOrBlank()) return emptyList()
    val out = ArrayList<Fence>()
    try {
      val arr = JSONArray(json)
      for (i in 0 until arr.length()) {
        if (out.size >= MAX_FENCES) {
          Log.w(LOG_TAG, "plano com ${arr.length()} cercas: cortado em $MAX_FENCES (limite do Play Services)")
          break
        }
        val o = arr.optJSONObject(i) ?: continue
        val id = o.optString("id", "")
        val lat = o.optDouble("lat", Double.NaN)
        val lng = o.optDouble("lng", Double.NaN)
        val radius = o.optDouble("radius", Double.NaN)
        val transition = when (o.optString("transition", "")) {
          "enter" -> Geofence.GEOFENCE_TRANSITION_ENTER
          "exit" -> Geofence.GEOFENCE_TRANSITION_EXIT
          else -> 0
        }
        if (id.isEmpty() || transition == 0) continue
        if (lat.isNaN() || lng.isNaN() || radius.isNaN()) continue
        if (lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0 || radius <= 0.0) continue
        out.add(Fence(id, lat, lng, radius.toFloat(), transition))
      }
    } catch (e: Exception) {
      Log.w(LOG_TAG, "plano de cercas ilegivel: ${e.javaClass.simpleName}")
      return emptyList()
    }
    return out
  }

  private fun pendingIntent(context: Context): PendingIntent {
    // O sistema ACRESCENTA extras ao Intent da transicao -> MUTABLE (obrigatorio
    // no Android 12+; o Intent e explicito, entao e permitido no 14+).
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
    val intent = Intent(context, AppBlockGeofenceReceiver::class.java).setAction(ACTION_TRANSITION)
    return PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags)
  }

  private fun hasLocationPermission(context: Context): Boolean {
    val fine = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!fine) return false
    // Android 10+: cerca so entrega com o app fechado se for "o tempo todo".
    return Build.VERSION.SDK_INT < 29 ||
      context.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
  }

  /**
   * Substitui TODAS as cercas pelo plano. Plano vazio = remove tudo. `done`
   * recebe o resultado textual (a ponte JS devolve ao app e o log registra):
   * "registered:N" | "cleared" | "no-permission" | "unavailable:<codigo>".
   * Idempotente (remove e adiciona), seguro para chamar a cada sincronizacao.
   */
  @SuppressLint("MissingPermission") // checado em hasLocationPermission
  fun sync(context: Context, planJson: String, persist: Boolean, done: (String) -> Unit) {
    val app = context.applicationContext
    val fences = planFences(planJson)
    if (persist) prefs(app).edit().putString(KEY_PLAN, if (fences.isEmpty()) "" else planJson).apply()

    val client = try {
      LocationServices.getGeofencingClient(app)
    } catch (e: Exception) {
      Log.w(LOG_TAG, "Geofencing API indisponivel (Play Services?): ${e.javaClass.simpleName}")
      done("unavailable:client")
      return
    }
    val pi = pendingIntent(app)

    if (fences.isEmpty()) {
      client.removeGeofences(pi).addOnCompleteListener {
        Log.i(LOG_TAG, "cercas removidas (plano vazio)")
        done("cleared")
      }
      return
    }
    if (!hasLocationPermission(app)) {
      client.removeGeofences(pi)
      Log.w(LOG_TAG, "sem permissao de localizacao \"o tempo todo\": ${fences.size} cercas NAO registradas")
      done("no-permission")
      return
    }

    val request = GeofencingRequest.Builder()
      // 0 = sem gatilho inicial: quem esta dentro NAO gera "entrou" ao registrar.
      // O baseline do servidor vem do relato de sincronizacao (JS) / presenca.
      .setInitialTrigger(0)
      .addGeofences(fences.map {
        Geofence.Builder()
          .setRequestId(it.id)
          .setCircularRegion(it.lat, it.lng, it.radius)
          .setExpirationDuration(Geofence.NEVER_EXPIRE)
          .setTransitionTypes(it.transition)
          .setNotificationResponsiveness(NOTIFICATION_RESPONSIVENESS_MS)
          .build()
      })
      .build()

    // remove -> add: troca atomica o bastante; um add repetido com o mesmo
    // requestId ja substitui, mas o remove limpa cercas de zonas apagadas.
    client.removeGeofences(pi).addOnCompleteListener {
      try {
        client.addGeofences(request, pi)
          .addOnSuccessListener {
            Log.i(LOG_TAG, "cercas registradas: ${fences.size} (${fences.count { f -> f.transition == Geofence.GEOFENCE_TRANSITION_ENTER }} de entrada, ${fences.count { f -> f.transition == Geofence.GEOFENCE_TRANSITION_EXIT }} de saida)")
            done("registered:${fences.size}")
          }
          .addOnFailureListener { e ->
            val code = (e as? com.google.android.gms.common.api.ApiException)?.statusCode
            val name = if (code != null) GeofenceStatusCodes.getStatusCodeString(code) else e.javaClass.simpleName
            Log.w(LOG_TAG, "addGeofences falhou: $name (${fences.size} cercas)")
            done("unavailable:${code ?: "erro"}")
          }
      } catch (e: SecurityException) {
        Log.w(LOG_TAG, "addGeofences recusado: SecurityException")
        done("no-permission")
      }
    }
  }

  /** Re-registra o plano gravado (boot / atualizacao do app). `done` roda no fim, para o goAsync do chamador. */
  fun restore(context: Context, done: () -> Unit) {
    val plan = prefs(context).getString(KEY_PLAN, null)
    if (plan.isNullOrBlank()) {
      done()
      return
    }
    sync(context, plan, persist = false) { result ->
      Log.i(LOG_TAG, "restauracao apos reboot/atualizacao: $result")
      done()
    }
  }

  // --------------------------------------------------------------------------
  // Transicao (roda numa thread de fundo do receptor, app possivelmente fechado)
  // --------------------------------------------------------------------------

  private class Fix(val location: Location, val source: String)

  /**
   * Pega uma posicao FRESCA e a reporta. Bloqueante: chamar so de thread de fundo.
   * `triggering` e a posicao que o proprio Play Services anexa ao evento (reserva).
   */
  @SuppressLint("MissingPermission")
  fun handleTransition(context: Context, transition: Int, fenceCount: Int, triggering: Location?) {
    val app = context.applicationContext
    val kind = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) "ENTRADA" else "SAIDA"
    val wl = (app.getSystemService(Context.POWER_SERVICE) as? PowerManager)
      ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wardyou:geofence")
    try {
      wl?.acquire(WAKELOCK_MS)
      val started = SystemClock.elapsedRealtime()
      val fix = obtainFix(app, triggering)
      val fixMs = SystemClock.elapsedRealtime() - started
      val outcome: String
      if (fix == null) {
        outcome = "sem posicao (fix=nenhum, ${fixMs}ms)"
      } else {
        val http = report(app, fix.location)
        outcome = "fix=${fix.source} (${fixMs}ms) http=${http.first} tentativas=${http.second}"
      }
      val line = "transicao $kind cercas=$fenceCount $outcome"
      Log.i(LOG_TAG, line)
      prefs(app).edit()
        .putLong(KEY_LAST_AT, System.currentTimeMillis())
        .putString(KEY_LAST_RESULT, "$kind $outcome")
        .apply()
    } catch (e: Exception) {
      Log.w(LOG_TAG, "transicao $kind falhou: ${e.javaClass.simpleName}")
    } finally {
      try { if (wl?.isHeld == true) wl.release() } catch (ignored: Exception) {}
    }
  }

  @SuppressLint("MissingPermission")
  private fun obtainFix(context: Context, triggering: Location?): Fix? {
    if (hasLocationPermission(context)) {
      val client = LocationServices.getFusedLocationProviderClient(context)
      val cts = CancellationTokenSource()
      try {
        val fresh = Tasks.await(
          client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token),
          FIX_TIMEOUT_MS, TimeUnit.MILLISECONDS,
        )
        if (fresh != null) return Fix(fresh, "fresh")
      } catch (e: TimeoutException) {
        cts.cancel()
        Log.w(LOG_TAG, "getCurrentLocation: sem resposta em ${FIX_TIMEOUT_MS}ms")
      } catch (e: ExecutionException) {
        Log.w(LOG_TAG, "getCurrentLocation falhou: ${e.cause?.javaClass?.simpleName ?: "erro"}")
      } catch (e: SecurityException) {
        Log.w(LOG_TAG, "getCurrentLocation: SecurityException")
      } catch (e: InterruptedException) {
        Thread.currentThread().interrupt()
      }
      try {
        val last = Tasks.await(client.lastLocation, 2, TimeUnit.SECONDS)
        if (last != null && System.currentTimeMillis() - last.time <= LAST_FIX_MAX_AGE_MS) return Fix(last, "last")
      } catch (ignored: Exception) {
        /* cai na posicao do evento */
      }
    } else {
      Log.w(LOG_TAG, "sem permissao \"o tempo todo\" na transicao: usando so a posicao do evento")
    }
    // O evento do Play Services traz a posicao que disparou a transicao.
    return if (triggering != null) Fix(triggering, "evento") else null
  }

  private fun batteryPercent(context: Context): Int? {
    val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager ?: return null
    val v = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    return if (v in 0..100) v else null
  }

  /** Devolve (codigo HTTP da ultima tentativa, tentativas feitas). Codigo 0 = sem resposta (rede) e -1 = sem credencial. */
  private fun report(context: Context, location: Location): Pair<Int, Int> {
    val p = prefs(context)
    val url = p.getString(KEY_REMOTE_URL, null)
    val token = p.getString(KEY_REMOTE_TOKEN, null)
    val expires = p.getLong(KEY_REMOTE_EXPIRES, 0L)
    if (url.isNullOrBlank() || token.isNullOrBlank()) {
      Log.w(LOG_TAG, "sem token de geofence (setGeofenceRemote nunca chamado): nada reportado")
      return Pair(-1, 0)
    }
    if (expires in 1..System.currentTimeMillis()) {
      Log.w(LOG_TAG, "token de geofence vencido: o app precisa ser aberto para renovar; tentando mesmo assim")
    }
    if (!url.startsWith("https://") && !url.startsWith("http://")) {
      Log.w(LOG_TAG, "baseUrl invalida")
      return Pair(-1, 0)
    }
    val body = JSONObject()
      .put("latitude", location.latitude)
      .put("longitude", location.longitude)
    if (location.hasAccuracy() && location.accuracy >= 0f) body.put("accuracyMeters", location.accuracy.toDouble())
    batteryPercent(context)?.let { body.put("batteryLevel", it) }
    val payload = body.toString().toByteArray(Charsets.UTF_8)

    var code = 0
    var attempts = 0
    for (delay in ATTEMPT_DELAYS_MS) {
      if (delay > 0) {
        try { Thread.sleep(delay) } catch (ignored: InterruptedException) { Thread.currentThread().interrupt(); break }
      }
      attempts++
      code = post("$url/api/v1/locations/geofence-report", token, payload)
      if (code in 200..299) break
      // 4xx definitivo (token recusado, payload ruim): repetir nao muda nada. 429/408 e rede/5xx tentam de novo.
      if (code in 400..499 && code != 408 && code != 429) break
    }
    if (code == 401) Log.w(LOG_TAG, "token de geofence recusado (401): o app renova ao ser aberto")
    return Pair(code, attempts)
  }

  private fun post(url: String, token: String, payload: ByteArray): Int {
    var conn: HttpURLConnection? = null
    return try {
      conn = (URL(url).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = HTTP_TIMEOUT_MS
        readTimeout = HTTP_TIMEOUT_MS
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
        setRequestProperty("Authorization", "Bearer $token")
      }
      conn.outputStream.use { it.write(payload) }
      val code = conn.responseCode
      // Drena o corpo para a conexao poder ser reaproveitada/fechada limpa.
      try { (if (code >= 400) conn.errorStream else conn.inputStream)?.use { it.readBytes() } } catch (ignored: Exception) {}
      code
    } catch (e: Exception) {
      Log.w(LOG_TAG, "POST do geofence falhou (rede/DNS/TLS): ${e.javaClass.simpleName}")
      0
    } finally {
      conn?.disconnect()
    }
  }
}
