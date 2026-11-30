package dev.kiste.gymtracker

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Data bridge web app -> home-screen widgets (src/native/widgetBridge.ts).
 * update({ widget?: "lastWorkout" | "heatmap", payload: string | null }): stores the JSON for that kind of widget
 * and redraws those widgets. Without `widget` it is "lastWorkout" (older web builds).
 */
@CapacitorPlugin(name = "WidgetBridge")
class WidgetBridgePlugin : Plugin() {
    @PluginMethod
    fun update(call: PluginCall) {
        val payload = if (call.data.isNull("payload")) null else call.getString("payload")
        when (call.getString("widget") ?: "lastWorkout") {
            "lastWorkout" -> {
                LastWorkoutWidget.store(context, payload)
                LastWorkoutWidget.refreshAll(context)
            }
            "heatmap" -> {
                HeatmapWidget.store(context, payload)
                HeatmapWidget.refreshAll(context)
            }
            else -> return call.reject("Unknown widget")
        }
        call.resolve()
    }
}
