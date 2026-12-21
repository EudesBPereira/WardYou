package expo.modules.appblock

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.provider.Settings

/**
 * Two small, stateless answers the rest of the module shares:
 *
 *  1. WHICH CATEGORY is an installed app? (`categoryOf`) - the vocabulary the
 *     rest of the product speaks (parentalService AppCategory, enforcementLogic
 *     blockGames/blockSocial/blockVideo, the guardian's app list): "Games",
 *     "Social", "Video" drive enforcement; the others are informational.
 *     Before 2026-12-20 every reported app arrived as "Other", so a "block
 *     games" schedule had nothing to match.
 *
 *  2. WHICH PACKAGES must NOT count as screen time? (`uncountedPackages`) - the
 *     launcher, WardYou itself, system UI and Settings. Field bug 2026-12-20:
 *     on a Redmi the usage report was 90 of 93 minutes "Launcher do sistema":
 *     the blocker kicks the child to Home, and time parked on Home was being
 *     charged against the daily limit and shown as the most-used app.
 */
object AppBlockCategories {

  /** ApplicationInfo.category (API 26+; the constants are compile-time ints) +
   *  the legacy FLAG_IS_GAME -> the app's vocabulary. Never throws. */
  @Suppress("DEPRECATION")
  fun categoryOf(info: ApplicationInfo?): String {
    if (info == null) return "Other"
    try {
      // `category` only exists on API 26+ (older: field missing = Error, not Exception).
      if (android.os.Build.VERSION.SDK_INT >= 26) when (info.category) {
        ApplicationInfo.CATEGORY_GAME -> return "Games"
        ApplicationInfo.CATEGORY_SOCIAL -> return "Social"
        ApplicationInfo.CATEGORY_VIDEO -> return "Video"
        ApplicationInfo.CATEGORY_AUDIO -> return "Audio"
        ApplicationInfo.CATEGORY_IMAGE -> return "Image"
        ApplicationInfo.CATEGORY_NEWS -> return "News"
        ApplicationInfo.CATEGORY_MAPS -> return "Maps"
        ApplicationInfo.CATEGORY_PRODUCTIVITY -> return "Productivity"
        8 -> return "Accessibility" // CATEGORY_ACCESSIBILITY (API 31)
      }
      if ((info.flags and ApplicationInfo.FLAG_IS_GAME) != 0) return "Games"
    } catch (e: Exception) {
      // OEM quirk: an unreadable category is just "Other".
    }
    return "Other"
  }

  /**
   * Packages whose foreground time is not screen time. Resolved at RUNTIME -
   * never hardcode `com.miui.home`: every OEM ships its own launcher, and the
   * user may have installed another (Nova, Pixel Launcher...).
   *
   * Settings is excluded on purpose: it is not entertainment, and the child
   * needs it for Wi-Fi/Bluetooth/volume, so charging it would punish exactly the
   * visits the blocker already allows.
   */
  /**
   * Every enabled keyboard (IME) plus the current default one. A keyboard is
   * part of the SYSTEM, not an app the child "uses": seen on the Redmi
   * (2026-12-20), the firewall treated Gboard as a not-allowed app and kicked
   * the child Home the moment ANY text field was tapped -- typing was
   * impossible everywhere, WardYou included.
   */
  fun keyboardPackages(context: Context): Set<String> {
    val out = HashSet<String>()
    try {
      val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE)
        as? android.view.inputmethod.InputMethodManager
      imm?.enabledInputMethodList?.forEach { out.add(it.packageName) }
    } catch (e: Exception) {
      // best-effort
    }
    try {
      // "com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME"
      Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
        ?.substringBefore('/')?.takeIf { it.isNotBlank() }?.let { out.add(it) }
    } catch (e: Exception) {
      // best-effort
    }
    return out
  }

  fun uncountedPackages(context: Context): Set<String> {
    val out = HashSet<String>()
    out.add(context.packageName)
    out.addAll(keyboardPackages(context))
    out.add("android")
    out.add("com.android.systemui")
    out.add("com.android.settings")
    val pm = context.packageManager
    try {
      val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
      for (ri in pm.queryIntentActivities(home, 0)) {
        ri.activityInfo?.packageName?.let { out.add(it) }
      }
    } catch (e: Exception) {
      // best-effort: the static names above still apply
    }
    try {
      pm.resolveActivity(Intent(Settings.ACTION_SETTINGS), 0)?.activityInfo?.packageName?.let { out.add(it) }
    } catch (e: Exception) {
      // idem
    }
    return out
  }
}
