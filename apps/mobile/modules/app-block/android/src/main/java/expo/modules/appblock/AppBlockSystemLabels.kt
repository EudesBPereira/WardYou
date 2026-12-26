package expo.modules.appblock

import android.content.Context
import android.util.Log

/**
 * How THIS phone writes "Force stop", "Uninstall", "Use %1$s"... in the language it
 * is set to, read by NAME from the Settings / security / installer packages. It is
 * what lets the Settings guard work in any language and OEM wording instead of only
 * in the pt/en/es/fr lists of [AppBlockSettingsGuard].
 *
 * Names: AOSP Settings (checked on Android 12 and 14), MIUI security center and the
 * Google / MIUI installers (checked on a Redmi Note 10, 2026-12-26). A name the
 * package does not have is skipped; with none, the fixed lists still apply.
 */
object AppBlockSystemLabels {
  private const val TAG = "wardyou-a11y"

  private val PACKAGES = listOf(
    "com.android.settings",
    "com.samsung.android.settings",
    "com.miui.securitycenter",
    "com.google.android.packageinstaller",
    "com.android.packageinstaller",
    "com.miui.packageinstaller",
    "com.miui.global.packageinstaller",
    "com.samsung.android.packageinstaller",
  )

  private val DANGER = listOf(
    "force_stop", "uninstall_text", "disable_text", "clear_user_data_text",
    "app_manager_clear_all_data", "app_manager_menu_clear_data", "app_manager_disable_text",
    "app_manager_uninstall", "app_manager_uninstall_button_text", "app_manager_unstall_application",
    "menu_item_force_stop", "menu_item_uninstall",
    "storage_app_detail_clear_all_data", "storage_app_detail_uninstall_app",
    "storage_app_manager_disable_text", "storage_app_manager_uninstall_application",
  )
  private val DEACTIVATE = listOf("remove_device_admin")
  private val SERVICE = listOf(
    "accessibility_service_primary_switch_title", "accessibility_service_master_switch_title", "disable_service_title",
  )
  private val UNINSTALL = listOf("uninstall", "uninstall_application_title", "uninstall_application_text")
  private val CONFIRM_TITLES = listOf(
    "force_stop_dlg_title", "clear_data_dlg_title",
    "app_manager_force_stop_dlg_title", "app_manager_clear_dlg_title", "storage_app_detail_clear_all_dialog_title",
  )
  private val CONFIRM_BODIES = listOf(
    "force_stop_dlg_text", "clear_data_dlg_text",
    "app_manager_force_stop_dlg_text", "app_manager_clear_data_dlg_message", "storage_app_detail_clear_all_dialog_message",
  )

  /** Google/OEM builds are renamed APKs: com.google.android.packageinstaller keeps its
   *  texts under "com.android.packageinstaller" (seen on Android 12 and 14). */
  private fun resourcePackages(pkg: String): List<String> =
    listOf(pkg, if (pkg.contains("installer")) "com.android.packageinstaller" else "com.android.settings").distinct()

  @Volatile private var cached: Pair<String, AppBlockSettingsGuard.SystemLabels>? = null

  /** Cached per system language (changing it re-reads). Never throws. */
  fun get(context: Context): AppBlockSettingsGuard.SystemLabels {
    val lang = context.resources.configuration.locales.toLanguageTags()
    cached?.let { if (it.first == lang) return it.second }
    val resources = PACKAGES.mapNotNull { pkg ->
      try {
        pkg to context.packageManager.getResourcesForApplication(pkg)
      } catch (e: Exception) {
        null // not on this phone
      }
    }
    fun read(names: List<String>): List<String> = resources.flatMap { (pkg, res) ->
      names.mapNotNull { name ->
        try {
          val id = resourcePackages(pkg).firstNotNullOfOrNull { rp -> res.getIdentifier(name, "string", rp).takeIf { it != 0 } } ?: 0
          if (id == 0) null else res.getText(id).toString().takeIf { it.isNotBlank() }
        } catch (e: Exception) {
          null
        }
      }
    }.distinct()
    val labels = AppBlockSettingsGuard.SystemLabels(
      danger = read(DANGER),
      deactivate = read(DEACTIVATE),
      serviceTemplates = read(SERVICE),
      uninstall = read(UNINSTALL),
      confirmTitles = read(CONFIRM_TITLES),
      confirmBodies = read(CONFIRM_BODIES),
    )
    // Result, not intention: an empty "botoes" means this phone hides its labels and
    // the guard only knows the four fixed languages.
    Log.i(TAG, "guarda rotulos-do-sistema idioma=$lang pacotes=${resources.size} botoes=${labels.danger} servico=${labels.serviceTemplates} instalador=${labels.uninstall}")
    cached = lang to labels
    return labels
  }
}
