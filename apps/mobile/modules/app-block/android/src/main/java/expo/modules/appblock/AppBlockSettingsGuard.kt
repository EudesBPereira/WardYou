package expo.modules.appblock

import java.text.Normalizer

/**
 * Pure classifier for the "guarda das Configuracoes" (anti-tamper): given the
 * visible texts of a Settings window, decides whether it is one of the screens
 * that can switch WardYou's protection off. Mirrors
 * apps/mobile/src/features/parental/settingsGuard.ts LINE FOR LINE -- that TS
 * file is the tested spec (settingsGuard.test.ts, plain `node --test`); change
 * one, change the other. See it for the rationale (force-stop removes the
 * accessibility service from enabled_accessibility_services).
 *
 * False positives lock the child out of Settings: every rule needs the app
 * NAME and a signal specific to the dangerous screen, buttons are matched by
 * equality (never "contains"), and the whole rest of Settings returns null.
 */
object AppBlockSettingsGuard {
  const val KIND_SETTINGS = "settings"
  const val KIND_INSTALLER = "installer"

  const val SCREEN_APP_INFO = "app-info"
  const val SCREEN_ACCESSIBILITY = "accessibility"
  const val SCREEN_DEVICE_ADMIN = "device-admin"
  const val SCREEN_UNINSTALL = "uninstall"

  private val MARK = Regex("\\p{M}")
  private val QUOTES = Regex("[‘’'`]")
  private val SPACES = Regex("\\s+")
  private val TAIL = Regex("[\\s.?!…:]+$")

  private val DANGER_BUTTONS = setOf(
    "forcar parada", "force stop", "forzar detencion", "forcer l arret",
    "desinstalar", "uninstall", "desinstaller",
    "desativar", "desabilitar", "disable", "desactivar", "deshabilitar", "desactiver",
    "limpar dados", "limpar armazenamento", "clear data", "clear storage",
    "borrar datos", "borrar almacenamiento",
    "effacer les donnees", "supprimer les donnees", "vider l espace de stockage",
  )
  private val DEACTIVATE_PREFIXES = listOf("desativar", "deactivate", "desactivar", "desactiver")
  private val USE_PREFIXES = listOf("usar ", "use ", "utilizar ", "utiliser ")
  private val STOP_PREFIXES = listOf("parar ", "stop ", "detener ", "arreter ")
  private val UNINSTALL_WORDS = listOf("desinstal", "uninstall")

  /** Lowercase, no diacritics, apostrophes -> space, single-spaced. */
  fun normalize(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFD)
      .replace(MARK, "")
      .lowercase()
      .replace(QUOTES, " ")
      .replace(SPACES, " ")
      .trim()

  /** First 32 normalized chars of a localized marker string. */
  fun snippet(s: String): String = normalize(s).take(32)

  private fun startsWithWord(t: String, prefix: String): Boolean {
    if (!t.startsWith(prefix)) return false
    if (t.length == prefix.length) return true
    return !t[prefix.length].isLetter()
  }

  /**
   * @param serviceDescription localized accessibility-service descriptions
   * @param adminTexts localized device-admin description + disable warnings
   * @return one of the SCREEN_* constants, or null for any other screen
   */
  fun classify(
    rawTexts: List<String>,
    kind: String,
    serviceDescription: List<String>,
    adminTexts: List<String>,
  ): String? {
    val texts = rawTexts.map { normalize(it) }.filter { it.isNotEmpty() }
    if (texts.none { it.contains("wardyou") }) return null

    if (kind == KIND_INSTALLER) {
      return if (texts.any { t -> UNINSTALL_WORDS.any { t.contains(it) } }) SCREEN_UNINSTALL else null
    }

    fun has(snips: List<String>) = snips.any { s -> s.isNotEmpty() && texts.any { it.contains(s) } }

    // Device admin: only the DEACTIVATE variant is guarded (activation, used by
    // the onboarding, must keep working).
    if (has(adminTexts.map { snippet(it) })) {
      return if (texts.any { t -> DEACTIVATE_PREFIXES.any { startsWithWord(t, it) } }) SCREEN_DEVICE_ADMIN else null
    }

    val withName = texts.filter { it.contains("wardyou") }
    if (
      has(serviceDescription.map { snippet(it) }) ||
      withName.any { t -> t.length <= 60 && USE_PREFIXES.any { t.startsWith(it) } } ||
      withName.any { t -> t.length <= 80 && STOP_PREFIXES.any { t.startsWith(it) } }
    ) {
      return SCREEN_ACCESSIBILITY
    }

    if (texts.any { it.length <= 40 && DANGER_BUTTONS.contains(it.replace(TAIL, "")) }) return SCREEN_APP_INFO
    return null
  }

  // --- Trusted window (WardYou itself opened App info) ----------------------
  // See settingsGuard.ts: for ~60s after the APP opened App info (permission
  // shortcuts), the page passes and only the force-stop / clear-data
  // CONFIRMATION dialog is refused. Those dialogs do not carry the app name.

  const val SCREEN_CONFIRM = "confirm"

  private val LEADING_INVERTED = Regex("^[¿¡]+\\s*")

  private val CONFIRM_TITLES = listOf(
    "forcar parada", "force stop", "forzar detencion", "forzar la detencion",
    "quieres forzar la detencion", "forcer l arret",
    "limpar dados", "excluir dados", "apagar dados", "clear data", "clear app data",
    "delete app data", "borrar datos", "eliminar datos", "effacer les donnees",
    "supprimer les donnees",
  )

  private val CONFIRM_BODIES = listOf(
    "se voce forcar a parada", "se forcar a parada", "forcar a parada de um app",
    "if you force stop", "si fuerzas la detencion", "si fuerza la detencion",
    "si vous forcez l arret", "all this app s data will be deleted",
    "todos os dados deste app", "todos los datos de esta aplicacion",
    "toutes les donnees de cette application",
  )

  /** Does this window show the confirmation of force-stop / clear-data? */
  fun isDangerConfirmation(rawTexts: List<String>): Boolean {
    for (raw in rawTexts) {
      val t = normalize(raw).replace(LEADING_INVERTED, "")
      if (t.isEmpty() || t.length > 120) continue
      if (CONFIRM_BODIES.any { t.startsWith(it) }) return true
      if (t.length <= 60 && raw.trim().endsWith("?")) {
        val head = t.replace(TAIL, "")
        if (CONFIRM_TITLES.any { head == it || startsWithWord(head, it) }) return true
      }
    }
    return false
  }

  /**
   * [classify] plus the trusted window. Accessibility detail, device admin and
   * uninstall are never trusted.
   */
  fun decide(
    rawTexts: List<String>,
    kind: String,
    serviceDescription: List<String>,
    adminTexts: List<String>,
    trusted: Boolean,
  ): String? {
    val screen = classify(rawTexts, kind, serviceDescription, adminTexts)
    if (!trusted || kind != KIND_SETTINGS) return screen
    if (screen != null && screen != SCREEN_APP_INFO) return screen
    return if (isDangerConfirmation(rawTexts)) SCREEN_CONFIRM else null
  }
}
