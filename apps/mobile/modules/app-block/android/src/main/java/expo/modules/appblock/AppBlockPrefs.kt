package expo.modules.appblock

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray

private const val PREFS_NAME = "wardyou_app_block_prefs"
private const val KEY_ENABLED = "enforcement_enabled"
private const val KEY_BLOCK_ALL = "block_all"
private const val KEY_BLOCKED_PACKAGES = "blocked_packages"
private const val KEY_WHITELISTED_PACKAGES = "whitelisted_packages"
private const val KEY_BLOCKED_WEBSITES = "blocked_websites"

/**
 * Enforcement state cache shared between the JS layer (writer — computes the
 * decision every ~60s from the parental API, in the child device's own local
 * time) and the AccessibilityService (reader — a separate OS-managed process
 * that keeps enforcing the last known decision even if the RN app isn't
 * running). SharedPreferences is the simplest cross-process-safe store for
 * this; there is no sensitive data in it (just package names/booleans).
 */
object AppBlockPrefs {
  private fun prefs(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun write(
    context: Context,
    enabled: Boolean,
    blockAll: Boolean,
    blockedPackages: List<String>,
    whitelistedPackages: List<String>,
    hardBlockWindowsJson: String = "[]",
    tempAllowsJson: String = "{}",
    pauseUntilMillis: String = "0",
    blockedWebsites: List<String> = emptyList(),
    categoryWindowsJson: String = "[]",
    packageCategoriesJson: String = "{}",
    blockAdultContent: Boolean = false,
    usageLimitsJson: String = "{}",
  ) {
    prefs(context).edit()
      .putBoolean(KEY_BLOCK_ADULT, blockAdultContent)
      .putString(KEY_USAGE_LIMITS, usageLimitsJson)
      .putString(KEY_CATEGORY_WINDOWS, categoryWindowsJson)
      .putString(KEY_PACKAGE_CATEGORIES, packageCategoriesJson)
      .putBoolean(KEY_ENABLED, enabled)
      .putBoolean(KEY_BLOCK_ALL, blockAll)
      .putString(KEY_BLOCKED_PACKAGES, JSONArray(blockedPackages).toString())
      .putString(KEY_WHITELISTED_PACKAGES, JSONArray(whitelistedPackages).toString())
      .putString(KEY_HARD_WINDOWS, hardBlockWindowsJson)
      .putString(KEY_TEMP_ALLOWS, tempAllowsJson)
      .putLong(KEY_PAUSE_UNTIL, pauseUntilMillis.toLongOrNull() ?: 0L)
      .putString(KEY_BLOCKED_WEBSITES, JSONArray(blockedWebsites).toString())
      .apply()
  }

  // Time-dependent rules, evaluated NATIVELY against the device clock so they
  // keep working with the RN app closed (the cached decision alone would freeze
  // in time: a sleep window would never start, and a "liberado por 1h" grant
  // would never expire — a real hole while the app is killed).
  private const val KEY_HARD_WINDOWS = "hard_block_windows"
  private const val KEY_TEMP_ALLOWS = "temp_allows"
  private const val KEY_PAUSE_UNTIL = "pause_until_millis"
  // Offline release code (offlineCode.ts): apps free until this deadline. A key
  // of its own, NOT part of write(): every online sync rewrites the rules, and
  // a release the guardian handed out by phone must survive those syncs.
  private const val KEY_OFFLINE_RELEASE_UNTIL = "offline_release_until_millis"

  /** `[{"s":1320,"e":420,"d":127}]` — start/end in minutes since midnight,
   *  `d` = days bitmask (bit0=Mon). Any active window ⇒ hard block. */
  fun hardBlockWindows(context: Context): String =
    prefs(context).getString(KEY_HARD_WINDOWS, null) ?: "[]"

  /** `{"com.pkg": <epochMs>}` — temporary allows and their deadlines. */
  fun tempAllows(context: Context): String =
    prefs(context).getString(KEY_TEMP_ALLOWS, null) ?: "{}"

  /** Epoch ms deadline of a timed remote pause, or 0 when there is none (not
   *  paused, or an indefinite pause with no duration). See AppBlockTimeRules
   *  .isPauseActive for how this self-expires against the device clock. */
  fun pauseUntilMillis(context: Context): Long = prefs(context).getLong(KEY_PAUSE_UNTIL, 0L)

  fun offlineReleaseUntilMillis(context: Context): Long = prefs(context).getLong(KEY_OFFLINE_RELEASE_UNTIL, 0L)

  /** commit(), not apply(): the child is waiting on this to open an app. */
  fun setOfflineReleaseUntil(context: Context, untilMillis: Long) {
    prefs(context).edit().putLong(KEY_OFFLINE_RELEASE_UNTIL, untilMillis).commit()
  }

  fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

  fun isBlockAll(context: Context): Boolean = prefs(context).getBoolean(KEY_BLOCK_ALL, false)

  fun blockedPackages(context: Context): Set<String> =
    toSet(prefs(context).getString(KEY_BLOCKED_PACKAGES, null))

  /**
   * The guardian-allowed apps, MINUS any whose category is blocked by a
   * category schedule active RIGHT NOW (device clock). Doing the subtraction
   * here, where the service reads the list, is what lets a "bloquear jogos
   * 18h-21h" schedule start and end with the RN app closed - and it needs no
   * change in the AccessibilityService's own predicate. A live temporary allow
   * still wins: the service checks it before consulting this list.
   */
  fun whitelistedPackages(context: Context): Set<String> {
    val base = toSet(prefs(context).getString(KEY_WHITELISTED_PACKAGES, null))
    if (base.isEmpty()) return base
    val blocked = AppBlockTimeRules.categoryBlockedPackages(context)
    return if (blocked.isEmpty()) base else base - blocked
  }

  // Category-block schedules + each rule's category (see AppBlockTimeRules).
  private const val KEY_CATEGORY_WINDOWS = "category_block_windows"
  private const val KEY_PACKAGE_CATEGORIES = "package_categories"

  fun categoryWindows(context: Context): String =
    prefs(context).getString(KEY_CATEGORY_WINDOWS, null) ?: "[]"

  fun packageCategories(context: Context): String =
    prefs(context).getString(KEY_PACKAGE_CATEGORIES, null) ?: "{}"

  /** Domains to block inside a recognized browser (see
   *  AppBlockAccessibilityService.checkBlockedWebsite / AppBlockWebsiteRules). */
  fun blockedWebsites(context: Context): Set<String> =
    toSet(prefs(context).getString(KEY_BLOCKED_WEBSITES, null))

  private const val KEY_USAGE_LIMITS = "usage_limits"

  /** Screen-time limits, compared natively with today's usage (AppBlockUsage). */
  fun usageLimits(context: Context): String =
    prefs(context).getString(KEY_USAGE_LIMITS, null) ?: "{}"

  /** "Bloquear conteudo adulto" switch (see AppBlockAdultFilter). */
  fun isBlockAdult(context: Context): Boolean = prefs(context).getBoolean(KEY_BLOCK_ADULT, false)

  /** Any site filtering at all: a typed list or the adult switch. */
  fun hasWebsiteFiltering(context: Context): Boolean =
    isBlockAdult(context) || blockedWebsites(context).isNotEmpty()

  private const val KEY_BLOCK_ADULT = "block_adult_content"

  private fun toSet(json: String?): Set<String> {
    if (json.isNullOrEmpty()) return emptySet()
    return try {
      val arr = JSONArray(json)
      (0 until arr.length()).map { arr.getString(it) }.toSet()
    } catch (e: Exception) {
      emptySet()
    }
  }

  // --- Pending child requests (blocked-screen overlay → JS → API) ---
  // The overlay can't call the API (no auth session in native land); it queues
  // here and the JS layer posts, acknowledging each one only after the server
  // answered (a request taken out first was lost if the process died). Capped so a button-mashing kid can't
  // grow the prefs unbounded; the server throttles duplicates anyway.

  private const val KEY_PENDING_REQUESTS = "pending_requests"
  private const val MAX_PENDING = 20

  @Synchronized
  fun queuePendingRequest(context: Context, type: String, packageName: String?, label: String?, minutes: Int?) {
    try {
      val arr = try {
        JSONArray(prefs(context).getString(KEY_PENDING_REQUESTS, null) ?: "[]")
      } catch (e: Exception) {
        JSONArray()
      }
      if (arr.length() >= MAX_PENDING) return
      val obj = org.json.JSONObject().put("type", type)
        .put("id", java.util.UUID.randomUUID().toString())
        .put("at", System.currentTimeMillis())
      if (packageName != null) obj.put("packageName", packageName)
      if (label != null) obj.put("label", label)
      if (minutes != null) obj.put("minutes", minutes)
      arr.put(obj)
      prefs(context).edit().putString(KEY_PENDING_REQUESTS, arr.toString()).apply()
    } catch (e: Exception) {
      // best-effort
    }
  }

  fun pendingRequests(context: Context): String =
    prefs(context).getString(KEY_PENDING_REQUESTS, null) ?: "[]"

  /** Removes one delivered (or expired) request. */
  @Synchronized
  fun ackPendingRequest(context: Context, id: String) {
    try {
      val arr = JSONArray(pendingRequests(context))
      val left = JSONArray()
      for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        if (o.optString("id") != id) left.put(o)
      }
      prefs(context).edit().putString(KEY_PENDING_REQUESTS, left.toString()).apply()
    } catch (e: Exception) {
      prefs(context).edit().remove(KEY_PENDING_REQUESTS).apply()
    }
  }

  // --- Overlay self-diagnostic ---
  // The last blocked-screen overlay outcome ("a11y-overlay" / "app-overlay" /
  // "failed: ...") + when. Lets the setup screen confirm the panel actually
  // rendered on this exact device/OEM, turning a subjective "did it appear?"
  // into a hard signal.
  private const val KEY_OVERLAY_RESULT = "overlay_result"
  private const val KEY_OVERLAY_AT = "overlay_result_at"

  fun setLastOverlayResult(context: Context, result: String) {
    prefs(context).edit()
      .putString(KEY_OVERLAY_RESULT, result)
      .putLong(KEY_OVERLAY_AT, System.currentTimeMillis())
      .apply()
  }

  fun lastOverlayResult(context: Context): String? = prefs(context).getString(KEY_OVERLAY_RESULT, null)

  fun lastOverlayResultAt(context: Context): Long = prefs(context).getLong(KEY_OVERLAY_AT, 0L)

  // --- Device admin tamper flag ---
  // Set when the device-admin (uninstall protection) is deactivated. Survives
  // in prefs because the RN app is usually closed when it happens; the next
  // heartbeat forwards it to the guardian.
  private const val KEY_ADMIN_DISABLED = "admin_disabled"

  fun setAdminDisabledFlag(context: Context, disabled: Boolean) {
    prefs(context).edit().putBoolean(KEY_ADMIN_DISABLED, disabled).apply()
  }

  fun adminDisabledFlag(context: Context): Boolean = prefs(context).getBoolean(KEY_ADMIN_DISABLED, false)

  // --- Antifurto (Modo Guarda) armed state, NATIVE-persisted ---
  // Field bug fixed 2026-09-13: "Modo Guarda" used to live ONLY in the JS
  // Zustand store (src/stores/antifurto.ts, SecureStore-backed), which is
  // invisible to AppBlockAntifurtoService and to AppBlockBootReceiver after a
  // reboot — the whole reason the detector never fired with the app closed.
  // Mirrored here so the native side has its own durable copy, same pattern
  // as KEY_ENABLED above for parental enforcement. The JS store stays the
  // source of truth for the UI toggle; AppBlockModule.setAntifurtoArmed is
  // called every time it changes so this copy never drifts.
  private const val KEY_ANTIFURTO_ARMED = "antifurto_armed"
  private const val KEY_ANTIFURTO_SOUND_ENABLED = "antifurto_sound_enabled"

  fun setAntifurtoArmed(context: Context, armed: Boolean) {
    prefs(context).edit().putBoolean(KEY_ANTIFURTO_ARMED, armed).apply()
  }

  fun isAntifurtoArmed(context: Context): Boolean = prefs(context).getBoolean(KEY_ANTIFURTO_ARMED, false)

  /** Mirrors the "Sirene do antifurto" toggle (sos.tsx) so the native
   *  detector knows whether to arm the siren on a detected spike — the lock
   *  and the SOS still fire either way; only the siren is gated by this. */
  fun setAntifurtoSoundEnabled(context: Context, enabled: Boolean) {
    prefs(context).edit().putBoolean(KEY_ANTIFURTO_SOUND_ENABLED, enabled).apply()
  }

  fun isAntifurtoSoundEnabled(context: Context): Boolean =
    prefs(context).getBoolean(KEY_ANTIFURTO_SOUND_ENABLED, true)

  // --- Antifurto: credencial do SOS NATIVO (sem JS) ---
  // O servico do antifurto manda o SOS direto para a API quando dispara
  // (AppBlockAntifurtoRemote), porque com o app em segundo plano o JS nao sobe
  // a tempo (ou nunca). Para isso precisa de uma credencial que o nativo
  // enxergue: o JS emite um token ESPECIFICO do antifurto (POST
  // /api/v1/sos/antifurto/token) e o entrega via AppBlockModule.setAntifurtoRemote.
  // O token so serve para DISPARAR SOS desta conta e atualizar a posicao desse
  // SOS (nao le nada, nao troca senha, nao acessa a API normal) e expira em 30
  // dias. Fica em prefs PRIVADAS do app (MODE_PRIVATE), como o resto deste
  // arquivo; nunca vai para log.
  private const val KEY_AF_REMOTE_URL = "antifurto_remote_base_url"
  private const val KEY_AF_REMOTE_TOKEN = "antifurto_remote_token"
  private const val KEY_AF_REMOTE_EXPIRES = "antifurto_remote_expires_at"

  class AntifurtoRemote(val baseUrl: String, val token: String, val expiresAtMs: Long)

  fun setAntifurtoRemote(context: Context, baseUrl: String, token: String, expiresAtMs: Long) {
    prefs(context).edit()
      .putString(KEY_AF_REMOTE_URL, baseUrl.trim().trimEnd('/'))
      .putString(KEY_AF_REMOTE_TOKEN, token)
      .putLong(KEY_AF_REMOTE_EXPIRES, expiresAtMs)
      .commit() // sincrono: o processo pode morrer logo apos o arme
  }

  fun clearAntifurtoRemote(context: Context) {
    prefs(context).edit()
      .remove(KEY_AF_REMOTE_URL)
      .remove(KEY_AF_REMOTE_TOKEN)
      .remove(KEY_AF_REMOTE_EXPIRES)
      .commit()
  }

  /** A credencial gravada (mesmo expirada), ou null se nunca foi setada. */
  fun antifurtoRemote(context: Context): AntifurtoRemote? {
    val p = prefs(context)
    val url = p.getString(KEY_AF_REMOTE_URL, null)
    val token = p.getString(KEY_AF_REMOTE_TOKEN, null)
    if (url.isNullOrBlank() || token.isNullOrBlank()) return null
    return AntifurtoRemote(url, token, p.getLong(KEY_AF_REMOTE_EXPIRES, 0L))
  }

  // --- Volume do STREAM_ALARM antes da sirene (A5) ---
  // A sirene forca o volume de alarme ao maximo e, ate 2026-12-06, nunca o
  // devolvia: o despertador do dono ficava no talo para sempre. O valor
  // anterior mora AQUI e nao em memoria porque o processo pode morrer com a
  // sirene tocando (OEM agressivo, crash) -- sem copia duravel nao haveria
  // o que restaurar depois. -1 = nada salvo. O save usa commit() (sincrono)
  // pelo mesmo motivo: apply() grava em disco depois, e e justamente o
  // processo morrer logo apos subir o volume que queremos cobrir.
  private const val KEY_SIREN_PREV_VOLUME = "siren_prev_alarm_volume"

  /** Grava o volume anterior SO se ainda nao houver um salvo: numa reentrada
   *  (sirene reiniciada, processo ressuscitado) o volume atual ja e o maximo
   *  que NOS pusemos, e sobrescrever perderia o valor real do dono. */
  @Synchronized
  fun saveSirenPrevVolumeIfAbsent(context: Context, volume: Int): Boolean {
    val p = prefs(context)
    if (p.getInt(KEY_SIREN_PREV_VOLUME, -1) >= 0) return false
    p.edit().putInt(KEY_SIREN_PREV_VOLUME, volume).commit()
    return true
  }

  fun sirenPrevVolume(context: Context): Int = prefs(context).getInt(KEY_SIREN_PREV_VOLUME, -1)

  fun clearSirenPrevVolume(context: Context) {
    prefs(context).edit().remove(KEY_SIREN_PREV_VOLUME).apply()
  }

  // --- Antifurto trigger nonce (E16 / 06 A3) ---
  // The deep link wardyou://antifurto-triggered fires the SOS and locks the
  // screen, so ANY app or web page able to open a wardyou:// URL could raise a
  // false alarm to the whole family. The native detector therefore mints a
  // random one-time token each time it really triggers, puts it in the link it
  // alone sends (full-screen-intent PendingIntent + direct start) and keeps a
  // copy here; the JS route only proceeds if AppBlock.consumeAntifurtoNonce()
  // confirms the token. 128 bits from SecureRandom, 10 min validity (the
  // full-screen intent can wait for the owner to wake the phone).
  //
  // "Single use" has one deliberate exception: the SAME token may be presented
  // again for NONCE_REDELIVERY_MS after it was first accepted. The detector
  // sends the link twice on purpose (FSI notification + direct startActivity)
  // and the route may mount twice; rejecting the 2nd would bounce the owner
  // off the live alarm screen. The token is only ever inside our own intents,
  // so tolerating a redelivery does not help an attacker.
  private const val KEY_AF_NONCE = "antifurto_nonce"
  private const val KEY_AF_NONCE_AT = "antifurto_nonce_at"
  private const val KEY_AF_NONCE_USED_AT = "antifurto_nonce_used_at"
  private const val NONCE_TTL_MS = 10 * 60 * 1000L
  private const val NONCE_REDELIVERY_MS = 15 * 1000L

  @Synchronized
  fun issueAntifurtoNonce(context: Context): String {
    val bytes = ByteArray(16)
    java.security.SecureRandom().nextBytes(bytes)
    val nonce = bytes.joinToString("") { "%02x".format(it) }
    prefs(context).edit()
      .putString(KEY_AF_NONCE, nonce)
      .putLong(KEY_AF_NONCE_AT, System.currentTimeMillis())
      .putLong(KEY_AF_NONCE_USED_AT, 0L)
      .apply()
    return nonce
  }

  @Synchronized
  fun consumeAntifurtoNonce(context: Context, candidate: String?): Boolean {
    if (candidate.isNullOrEmpty()) return false
    val p = prefs(context)
    val stored = p.getString(KEY_AF_NONCE, null) ?: return false
    val now = System.currentTimeMillis()
    val issuedAt = p.getLong(KEY_AF_NONCE_AT, 0L)
    if (issuedAt <= 0L || now - issuedAt > NONCE_TTL_MS || now < issuedAt) return false
    // Constant-time compare: cheap, and keeps the habit.
    if (!java.security.MessageDigest.isEqual(stored.toByteArray(), candidate.toByteArray())) return false
    val usedAt = p.getLong(KEY_AF_NONCE_USED_AT, 0L)
    if (usedAt > 0L) return now - usedAt <= NONCE_REDELIVERY_MS
    p.edit().putLong(KEY_AF_NONCE_USED_AT, now).apply()
    return true
  }

  // --- Location sharing active on this device (ECA Digital art. 17 notice) ---
  // Mirrored from JS (presence tracking) so the child's persistent
  // notification can list "localizacao" among the active controls. Native
  // cannot read the JS storage where the consent flag lives.
  private const val KEY_LOCATION_CONTROL = "location_control_active"
  private const val KEY_LANGUAGE = "app_language"

  fun setLanguage(context: Context, lang: String) {
    prefs(context).edit().putString(KEY_LANGUAGE, lang).apply()
  }

  /** Language chosen in the app ("pt", "en"...), null until it is sent. */
  fun language(context: Context): String? = prefs(context).getString(KEY_LANGUAGE, null)

  fun setLocationControlActive(context: Context, active: Boolean) {
    prefs(context).edit().putBoolean(KEY_LOCATION_CONTROL, active).apply()
  }

  fun isLocationControlActive(context: Context): Boolean =
    prefs(context).getBoolean(KEY_LOCATION_CONTROL, false)

  /** Are there hard-block windows configured? (cheap string test, no parse) */
  fun hasHardBlockWindows(context: Context): Boolean {
    val json = hardBlockWindows(context).trim()
    return json.isNotEmpty() && json != "[]"
  }
}
