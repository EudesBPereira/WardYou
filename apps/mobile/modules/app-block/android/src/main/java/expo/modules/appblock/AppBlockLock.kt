package expo.modules.appblock

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.app.admin.DeviceAdminInfo
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.util.Log

/**
 * Shared "lock the screen right now" helper for the antifurto ("Modo Guarda")
 * flow. Extracted 2026-09-13 so the logic exists in exactly ONE place: before
 * this fix it was only reachable from AppBlockModule.lockScreen(), which
 * requires the JS bridge to be alive — useless for the native accelerometer
 * detector (AppBlockAntifurtoService), which by design must lock the screen
 * with the app fully closed and no JS runtime running at all.
 *
 * DECISION D10 (2026-12-06, launch plan): on an ADULT device the Modo Guarda
 * locks via the Device Admin `force-lock` policy -- NOT via the accessibility
 * service. Reason: the accessibility declaration on Google Play then stays
 * "parental control" only, and an adult device never needs a service that can
 * read screen content just to lock the phone. So the order is:
 *  1. DevicePolicyManager.lockNow() via the Device Admin registered by
 *     AppBlockDeviceAdminReceiver (force-lock only). This is the path the app
 *     ASKS for when arming the Modo Guarda on an adult device.
 *  2. AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN (API 28+), used ONLY when
 *     the service is already bound -- i.e. a child device, where the user has
 *     enabled it for parental enforcement anyway. It is never requested for
 *     antifurto and never a reason to show the accessibility screen.
 */
object AppBlockLock {
  const val LOG_TAG = "wardyou-antifurto"

  /** Which path actually issued the lock. */
  const val VIA_ADMIN = "device-admin"
  const val VIA_ACCESSIBILITY = "accessibility"

  fun isAdminActive(context: Context): Boolean {
    return try {
      val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        ?: return false
      dpm.isAdminActive(ComponentName(context, AppBlockDeviceAdminReceiver::class.java))
    } catch (e: Exception) {
      false
    }
  }

  /** Admin active AND the force-lock policy actually granted (the XML asks for
   *  it, but an OEM can drop it; without it lockNow() throws SecurityException). */
  private fun canForceLock(context: Context): Boolean {
    return try {
      val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        ?: return false
      val admin = ComponentName(context, AppBlockDeviceAdminReceiver::class.java)
      dpm.isAdminActive(admin) && dpm.hasGrantedPolicy(admin, DeviceAdminInfo.USES_POLICY_FORCE_LOCK)
    } catch (e: Exception) {
      false
    }
  }

  /** Issues the lock and returns WHICH path did it (`VIA_ADMIN` /
   *  `VIA_ACCESSIBILITY`), or null when nothing could lock the device.
   *  A non-null value means "the request was issued", not "the screen is
   *  locked" (lockNow/performGlobalAction are fire-and-forget) -- use
   *  [isKeyguardShowing] a moment later for the real outcome. */
  fun lockNowVia(context: Context): String? {
    if (canForceLock(context)) {
      try {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        if (dpm != null) {
          dpm.lockNow()
          return VIA_ADMIN
        }
      } catch (e: Exception) {
        Log.w(LOG_TAG, "lockNow() recusado: " + e.javaClass.simpleName)
      }
    }
    val service = AppBlockAccessibilityService.instance
    if (Build.VERSION.SDK_INT >= 28 && service != null) {
      try {
        if (service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN)) {
          return VIA_ACCESSIBILITY
        }
      } catch (e: Exception) {
        Log.w(LOG_TAG, "GLOBAL_ACTION_LOCK_SCREEN falhou: " + e.javaClass.simpleName)
      }
    }
    return null
  }

  /** Back-compat boolean wrapper. Returns whether a lock request was actually
   *  issued via either path (not proof the screen is now locked). */
  fun lockNow(context: Context): Boolean = lockNowVia(context) != null

  /** Is the keyguard showing right now? The post-hoc check that turns "I asked
   *  to lock" into "it is locked". `null` = could not be measured. */
  fun isKeyguardShowing(context: Context): Boolean? {
    return try {
      (context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager)?.isKeyguardLocked
    } catch (e: Exception) {
      null
    }
  }
}
