package dev.kiste.gymtracker

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/**
 * Ongoing notification during a workout (payload: src/native/liveWorkoutPayload.ts, v = 1).
 *
 * Short on purpose. Resting: "Rest" with a native countdown, below it the next set. Otherwise: the next set
 * ("Bench Press · Set 3/4") with weight × reps and the workout progress, counting up the workout time.
 * The progress bar has one segment per exercise.
 *
 * Android 16: asks to be "promoted" (Live Update) -> status-bar chip and, on Samsung One UI 8, the Now Bar on the
 * lock screen. Older versions show a normal ongoing notification.
 */
object LiveWorkoutNotification {
    private const val CHANNEL = "workout_live"
    private const val ID = 4711

    private val handler = Handler(Looper.getMainLooper())
    private var last: JSONObject? = null
    private val restOver = Runnable { last?.let { render(appContext ?: return@Runnable, it) } }
    private var appContext: Context? = null

    fun show(context: Context, json: String) {
        val payload = try {
            JSONObject(json).takeIf { it.optInt("v") == 1 }
        } catch (e: Exception) {
            null
        } ?: return
        appContext = context.applicationContext
        last = payload
        render(context, payload)
    }

    fun cancel(context: Context) {
        handler.removeCallbacks(restOver)
        last = null
        NotificationManagerCompat.from(context).cancel(ID)
    }

    private fun render(context: Context, p: JSONObject) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return
        ensureChannel(context)
        handler.removeCallbacks(restOver)

        val now = System.currentTimeMillis()
        val restEnds = p.optJSONObject("rest")?.optLong("endsAt")?.takeIf { it > now }
        val next = p.optJSONObject("next")
        val done = p.optInt("done")
        val total = p.optInt("total")

        val setLine = next?.let {
            context.getString(R.string.live_set, it.optString("exercise"), it.optInt("setNumber"), it.optInt("setCount"))
        }
        val target = next?.takeUnless { it.isNull("target") }?.optString("target")
        val progress = context.getString(R.string.live_progress, done, total)

        val b = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setColor(WidgetLook.color(context, R.color.app_accent))
            .setSubText(p.optString("title"))
            .setContentIntent(WidgetLook.openApp(context))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setRequestPromotedOngoing(true)

        if (restEnds != null) {
            // Countdown runs in the system UI; at zero we switch to the "next set" view (if the process is alive,
            // otherwise the app does it when it next runs).
            b.setContentTitle(context.getString(R.string.live_rest))
                .setContentText(
                    if (setLine == null) context.getString(R.string.live_all_done)
                    else context.getString(R.string.live_next, listOfNotNull(setLine, target).joinToString(" · ")),
                )
                .setWhen(restEnds)
                .setChronometerCountDown(true)
            handler.postDelayed(restOver, restEnds - now + 300)
        } else {
            b.setContentTitle(setLine ?: context.getString(R.string.live_all_done))
                .setContentText(listOfNotNull(target, progress).joinToString(" · "))
                .setWhen(p.optLong("startedAt", now))
                .setChronometerCountDown(false)
            next?.let { b.setShortCriticalText("${it.optInt("setNumber")}/${it.optInt("setCount")}") }
        }

        val segments = p.optJSONArray("segments")
        if (total > 0 && segments != null && segments.length() > 0) {
            val style = NotificationCompat.ProgressStyle().setStyledByProgress(true).setProgress(done)
            for (i in 0 until segments.length()) {
                val n = segments.optInt(i)
                if (n > 0) style.addProgressSegment(NotificationCompat.ProgressStyle.Segment(n))
            }
            b.setStyle(style)
            b.setProgress(total, done, false) // pre-Android 16 fallback bar
        }

        try {
            manager.notify(ID, b.build())
        } catch (e: SecurityException) {
            // Permission revoked between the check and the post.
        }
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) != null) return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.live_channel), NotificationManager.IMPORTANCE_LOW)
                .apply {
                    description = context.getString(R.string.live_channel_description)
                    setShowBadge(false)
                },
        )
    }
}
