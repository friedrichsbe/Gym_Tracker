package dev.kiste.gymtracker

import android.content.ContentValues
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Saves an image into the phone's gallery (src/native/files.ts).
 * saveImage({ data: base64 PNG, filename }): inserts it into MediaStore under Pictures/Gym Tracker. Needs no storage
 * permission on Android 10+ (scoped storage); older versions would need a runtime permission and are rejected.
 */
@CapacitorPlugin(name = "MediaSaver")
class MediaSaverPlugin : Plugin() {
    @PluginMethod
    fun saveImage(call: PluginCall) {
        val data = call.getString("data") ?: return call.reject("Missing image data")
        val filename = call.getString("filename") ?: "gym-tracker.png"
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return call.reject("Saving to the gallery needs Android 10 or newer")
        try {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Gym Tracker")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return call.reject("Could not create the gallery entry")
            try {
                resolver.openOutputStream(uri)!!.use { it.write(Base64.decode(data, Base64.DEFAULT)) }
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null) // no half-written file left behind
                throw e
            }
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not save the image")
        }
    }
}
