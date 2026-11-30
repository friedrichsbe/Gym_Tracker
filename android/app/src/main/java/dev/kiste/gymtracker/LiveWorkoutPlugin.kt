package dev.kiste.gymtracker

import android.Manifest
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Bridge web app -> live workout notification (src/native/liveWorkout.ts).
 * update({ payload: string | null }): shows/updates the notification, null removes it.
 * ensurePermission(): Android 13+ asks for POST_NOTIFICATIONS unless already decided.
 */
@CapacitorPlugin(
    name = "LiveWorkout",
    permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])],
)
class LiveWorkoutPlugin : Plugin() {
    override fun handleOnResume() {
        super.handleOnResume()
        LiveWorkoutNotification.appVisible = true
    }

    override fun handleOnPause() {
        super.handleOnPause()
        LiveWorkoutNotification.appVisible = false
    }

    @PluginMethod
    fun update(call: PluginCall) {
        val payload = if (call.data.isNull("payload")) null else call.getString("payload")
        if (payload == null) LiveWorkoutNotification.cancel(context) else LiveWorkoutNotification.show(context, payload)
        call.resolve()
    }

    @PluginMethod
    fun ensurePermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState("notifications") == PermissionState.GRANTED
        ) {
            call.resolve(JSObject().put("granted", true))
        } else {
            requestPermissionForAlias("notifications", call, "permissionResult")
        }
    }

    @PermissionCallback
    private fun permissionResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }
}
