package expo.modules.appblock

import android.content.Context
import android.content.Intent
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Sends the block panel's requests ("ask to unlock", "+30 min") to the server
 * right away, even with WardYou closed.
 *
 * Why it exists (2026-12-21, measured on the Redmi): the panel queued the request
 * and poked the JS event - but with the app closed nobody listens. The child read
 * "request sent" and the guardian got nothing until the child opened WardYou.
 *
 * Runs the headless JS task registered in index.js (blockRequestsTask.ts), which
 * has the session. The queue only shrinks after the server answers, so a failure
 * here (no network, start refused) loses nothing: the location task retries.
 *
 * Also delivers the "I'm fine" tapped on the ring notification (`ringId`).
 */
class AppBlockRequestService : HeadlessJsTaskService() {
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    super.onStartCommand(intent, flags, startId)
    return START_NOT_STICKY // the queue persists; no need to redeliver the intent
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(
      TASK,
      Arguments.createMap().apply { intent?.getStringExtra(EXTRA_RING_ID)?.let { putString(EXTRA_RING_ID, it) } },
      TIMEOUT_MS,
      true,
    )

  companion object {
    private const val TASK = "wardyou-block-requests"
    private const val EXTRA_RING_ID = "ringId"
    private const val TIMEOUT_MS = 60_000L
    private const val LOG_TAG = "wardyou-parental"

    fun start(context: Context, answeredRingId: String? = null) {
      try {
        context.startService(Intent(context, AppBlockRequestService::class.java).putExtra(EXTRA_RING_ID, answeredRingId))
      } catch (e: Exception) {
        Log.w(LOG_TAG, "envio imediato recusado (${e.javaClass.simpleName}); pedido do painel fica na fila")
      }
    }
  }
}
