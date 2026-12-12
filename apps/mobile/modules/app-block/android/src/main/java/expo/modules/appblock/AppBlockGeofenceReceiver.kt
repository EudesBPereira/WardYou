package expo.modules.appblock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingEvent

/**
 * Recebe as transicoes de cerca do Play Services (ver AppBlockGeofence) e as
 * transforma em UM relato de posicao fresca. Funciona com o app FECHADO: o
 * sistema sobe o processo so para entregar este broadcast.
 *
 * `goAsync()` + thread propria, porque pegar um fix e fazer o POST leva alguns
 * segundos e o `onReceive` roda na main. O prazo de um broadcast em segundo plano
 * e ~60 s; AppBlockGeofence.handleTransition tem teto total < 40 s e segura um
 * wakelock parcial so durante isso.
 *
 * Nao exportado: o PendingIntent e explicito para este componente.
 */
class AppBlockGeofenceReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != AppBlockGeofence.ACTION_TRANSITION) return
    val event = GeofencingEvent.fromIntent(intent)
    if (event == null) {
      Log.w(AppBlockGeofence.LOG_TAG, "broadcast de geofence sem evento legivel")
      return
    }
    if (event.hasError()) {
      val code = event.errorCode
      Log.w(
        AppBlockGeofence.LOG_TAG,
        "erro do Geofencing: ${GeofenceStatusCodes.getStatusCodeString(code)} ($code)" +
          if (code == GeofenceStatusCodes.GEOFENCE_NOT_AVAILABLE) " -- localizacao desligada ou Play Services reiniciado; o app re-registra ao ser aberto" else "",
      )
      return
    }
    val transition = event.geofenceTransition
    if (transition != Geofence.GEOFENCE_TRANSITION_ENTER && transition != Geofence.GEOFENCE_TRANSITION_EXIT) {
      Log.i(AppBlockGeofence.LOG_TAG, "transicao ignorada (tipo=$transition)")
      return
    }
    val fenceCount = event.triggeringGeofences?.size ?: 0
    val triggering = event.triggeringLocation
    val app = context.applicationContext
    val pending = goAsync()
    Thread({
      try {
        AppBlockGeofence.handleTransition(app, transition, fenceCount, triggering)
      } finally {
        pending.finish()
      }
    }, "wardyou-geofence-transition").start()
  }
}
