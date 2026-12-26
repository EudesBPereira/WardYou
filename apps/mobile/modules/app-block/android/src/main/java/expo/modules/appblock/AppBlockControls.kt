package expo.modules.appblock

import android.app.AppOpsManager
import android.content.Context
import android.os.Build
import android.os.Process

/**
 * "Which controls are active on this device" -- the list shown in the child's
 * persistent notification (ECA Digital art. 17: the notice must say WHICH
 * controls are applied, not only that something is). Built from the state the
 * native side already holds, so it stays truthful with the RN app closed:
 *
 *  - apps:      any block-all / blocked / allow-listed package is configured
 *  - sites:     blocked websites configured
 *  - schedule:  sleep/hard-block windows configured
 *  - usage:     screen time per app is being read (Usage Access granted) and
 *               reported to the guardian
 *  - location:  mirrored by JS when the member shares their location
 *
 * Only controls that are REALLY on are listed. An empty result makes the
 * caller fall back to the generic text.
 */
object AppBlockControls {
  /** String resource ids of the active controls, in display order.
   *  [enforcerRunning] false = the accessibility service is measured dead, so
   *  apps/sites/schedule are configured but NOT applied and are left out. */
  fun activeLabelIds(context: Context, enforcerRunning: Boolean = true): List<Int> {
    val ids = ArrayList<Int>(5)
    try {
      if (enforcerRunning && AppBlockPrefs.isEnabled(context)) {
        if (AppBlockPrefs.isBlockAll(context) ||
          AppBlockPrefs.blockedPackages(context).isNotEmpty() ||
          AppBlockPrefs.whitelistedPackages(context).isNotEmpty()
        ) {
          ids.add(R.string.app_block_control_apps)
        }
        if (AppBlockPrefs.hasWebsiteFiltering(context)) {
          ids.add(R.string.app_block_control_sites)
        }
        if (AppBlockPrefs.hasHardBlockWindows(context)) {
          ids.add(R.string.app_block_control_schedule)
        }
      }
      if (hasUsageAccess(context)) ids.add(R.string.app_block_control_usage)
      if (AppBlockPrefs.isLocationControlActive(context)) ids.add(R.string.app_block_control_location)
    } catch (e: Exception) {
      // Never let the notification text break the foreground service.
    }
    return ids
  }

  /** Usage Access granted? Single implementation, shared with AppBlockModule. */
  fun hasUsageAccess(context: Context): Boolean {
    val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    } else {
      @Suppress("DEPRECATION")
      appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    }
    // Some OEM builds report MODE_DEFAULT (not MODE_ALLOWED) for a user-granted
    // usage access; the permission check itself is then authoritative
    // (PACKAGE_USAGE_STATS is appop-backed: GRANTED only when the user allowed it).
    if (mode == AppOpsManager.MODE_DEFAULT) {
      return context.checkCallingOrSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) ==
        android.content.pm.PackageManager.PERMISSION_GRANTED
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }
}
