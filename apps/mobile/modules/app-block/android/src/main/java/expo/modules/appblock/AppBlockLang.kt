package expo.modules.appblock

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * The language chosen INSIDE the app, for the texts native code writes on its
 * own (block panel, fixed notices, siren). Without it they followed the phone:
 * someone who picked Spanish in WardYou got the panel in the phone's language.
 * Sent by src/i18n/index.ts; until then the phone's language is used.
 */
object AppBlockLang {
  fun text(context: Context, id: Int, vararg args: Any): String {
    val lang = AppBlockPrefs.language(context)
    val localized = try {
      if (lang.isNullOrBlank()) context
      else context.createConfigurationContext(
        Configuration(context.resources.configuration).apply { setLocale(Locale.forLanguageTag(lang)) },
      )
    } catch (e: Exception) {
      context // wrong language beats no text
    }
    return if (args.isEmpty()) localized.getString(id) else localized.getString(id, *args)
  }
}
