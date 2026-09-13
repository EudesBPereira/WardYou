package expo.modules.appblock

import android.accessibilityservice.AccessibilityService
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.os.Build

/**
 * Shared "lock the screen right now" helper for the antifurto ("Modo Guarda")
 * flow. Extracted 2026-09-13 so the logic exists in exactly ONE place: before
 * this fix it was only reachable from AppBlockModule.lockScreen(), which
 * requires the JS bridge to be alive — useless for the native accelerometer
 * detector (AppBlockAntifurtoService), which by design must lock the screen
 * with the app fully closed and no JS runtime running at all.
 *
 * Two paths, in order:
 *  1. AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN (API 28+, no Device
 *     Admin needed) — the primary path, same as the power button.
 *  2. DevicePolicyManager.lockNow() via the Device Admin registered for
 *     uninstall-protection (AppBlockDeviceAdminReceiver) — fallback for
 *     Android < 9 or if the accessibility service isn't bound.
 */
object AppBlockLock {
  fun isAdminActive(context: Context): Boolean {
    return try {
      val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        ?: return false
      dpm.isAdminActive(ComponentName(context, AppBlockDeviceAdminReceiver::class.java))
    } catch (e: Exception) {
      false
    }
  }

  /** Returns whether a lock request was actually issued via either path (not
   *  proof the screen is now locked — performGlobalAction/lockNow are
   *  fire-and-forget, same as before this was extracted). */
  fun lockNow(context: Context): Boolean {
    val service = AppBlockAccessibilityService.instance
    if (Build.VERSION.SDK_INT >= 28 && service != null) {
      if (service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)) return true
    }
    if (isAdminActive(context)) {
      return try {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        dpm?.lockNow()
        true
      } catch (e: Exception) {
        false
      }
    }
    return false
  }
}
