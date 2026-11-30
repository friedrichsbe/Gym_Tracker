package dev.kiste.gymtracker

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat

/**
 * Foreground service while a workout runs. It does no work of its own: it only keeps the process from being frozen
 * in the background, so LiveWorkoutNotification can tick the rest countdown every second and vibrate when a rest is
 * over. Started on the first live-workout update, stopped when the workout ends (LiveWorkoutNotification.cancel).
 */
class LiveWorkoutService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = LiveWorkoutNotification.build(this)
        if (notification == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        ServiceCompat.startForeground(
            this,
            LiveWorkoutNotification.ID,
            notification,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            },
        )
        running = true
        // Not sticky: after the process was killed the app restores the notification when it next runs.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    companion object {
        @Volatile var running = false
    }
}
