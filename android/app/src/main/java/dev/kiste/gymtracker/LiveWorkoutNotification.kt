package dev.kiste.gymtracker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import kotlin.math.ceil

/**
 * Ongoing notification during a workout (payload: src/native/liveWorkoutPayload.ts, v = 1).
 *
 * Kept short so it also reads well in the status-bar chip and Samsung's Now Bar:
 * - Resting: title "Rest 1:23" (ticks every second), text "Chest Press Machine" (what comes after the rest).
 * - Cardio: title "Treadmill", text "Cardio · 4:15" (ticks every second).
 * - Working: title "Chest Press Machine", text "63 kg × 10 · Set 3/4".
 * The status-bar chip shows the workout time.
 * The small system timer next to the title always counts the total workout time; the progress bar has one segment
 * per exercise. While a workout runs, LiveWorkoutService keeps the process alive so the countdown keeps ticking and
 * the phone vibrates at the end of a rest even when the app is in the background.
 *
 * Android 16 asks to "promote" it (Live Update): status-bar chip, and the Now Bar on Samsung One UI 8.
 */
object LiveWorkoutNotification {
    const val ID = 4711
    private const val CHANNEL = "workout_live"

    private val handler = Handler(Looper.getMainLooper())
    private var appContext: Context? = null
    private var payload: JSONObject? = null
    /** Rest end we already reacted to (vibration), so a re-render does not buzz twice. */
    private var restHandled = 0L

    /** Set by LiveWorkoutPlugin: while the app is on screen it vibrates itself, so we stay quiet. */
    @Volatile var appVisible = false

    private val tick = Runnable { appContext?.let { render(it) } }

    fun show(context: Context, json: String) {
        val p = try {
            JSONObject(json).takeIf { it.optInt("v") in 1..2 }
        } catch (e: Exception) {
            null
        } ?: return
        appContext = context.applicationContext
        payload = p
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        if (!LiveWorkoutService.running) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, LiveWorkoutService::class.java))
                return // the service posts the notification via build() in onStartCommand
            } catch (e: Exception) {
                // Started from the background (not allowed on Android 12+): fall back to a plain notification.
            }
        }
        render(context)
    }

    fun cancel(context: Context) {
        handler.removeCallbacks(tick)
        payload = null
        context.stopService(Intent(context, LiveWorkoutService::class.java))
        NotificationManagerCompat.from(context).cancel(ID)
    }

    /** Current notification, for LiveWorkoutService.startForeground; null when there is nothing to show. */
    fun build(context: Context): Notification? {
        val p = payload ?: return null
        ensureChannel(context)
        handler.removeCallbacks(tick)
        val now = System.currentTimeMillis()
        val restEnds = p.optJSONObject("rest")?.optLong("endsAt") ?: 0L
        val resting = restEnds > now

        // Rest just ran out (not one that ended long ago, e.g. after a process restart): buzz once.
        if (!resting && restEnds > restHandled && now - restEnds < 10_000) {
            restHandled = restEnds
            if (!appVisible && p.optBoolean("vibrate", true)) vibrate(context)
        }

        val cardio = p.optJSONObject("cardio")
        val cardioDone = p.optInt("cardioDone")
        val next = p.optJSONObject("next")
        val done = p.optInt("done")
        val total = p.optInt("total")
        val workoutTitle = p.optString("title").ifBlank { context.getString(R.string.live_channel) }
        val exercise = next?.optString("exercise")
        val set = next?.let { context.getString(R.string.live_set, it.optInt("setNumber"), it.optInt("setCount")) }
        val target = next?.takeUnless { it.isNull("target") }?.optString("target")
        val progress = context.getString(R.string.live_progress, done, total)

        val b = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_workout)
            .setColor(WidgetLook.color(context, R.color.app_accent))
            .setContentIntent(WidgetLook.openApp(context))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setRequestPromotedOngoing(true)
            // Total workout time, counted by the system UI.
            .setWhen(p.optLong("startedAt", now))
            .setShowWhen(true)
            .setUsesChronometer(true)

        // No short critical text: Samsung's Now Bar prints it next to the text line, which doubled the countdown.
        if (resting) {
            val clock = clock(ceil((restEnds - now) / 1000.0).toLong())
            val afterRest = cardio?.optString("name")?.takeIf { it.isNotBlank() }
                ?: exercise
                ?: if (total == 0 && cardioDone > 0) context.getString(R.string.live_cardio_done)
                else context.getString(R.string.live_all_done)
            b.setContentTitle(gap(context.getString(R.string.live_rest, clock)))
                .setContentText(afterRest)
            // Next tick just after the next full second of the countdown.
            handler.postDelayed(tick, ((restEnds - now) % 1000).let { if (it == 0L) 1000L else it } + 20)
        } else if (cardio != null) {
            val cardioStarted = cardio.optLong("startedAt", now)
            val elapsedSec = ((now - cardioStarted) / 1000L).coerceAtLeast(0L)
            val cardioName = cardio.optString("name").ifBlank { context.getString(R.string.live_channel) }
            b.setContentTitle(gap(cardioName))
                .setContentText(context.getString(R.string.live_cardio_running, clock(elapsedSec)))
            // Next tick just after the next full second of the cardio timer.
            handler.postDelayed(tick, 1000L - ((now - cardioStarted).coerceAtLeast(0L) % 1000L) + 20)
        } else if (next != null) {
            b.setContentTitle(gap(exercise ?: workoutTitle))
                .setContentText(listOfNotNull(target, set).joinToString(" · "))
        } else if (total > 0) {
            b.setContentTitle(gap(context.getString(R.string.live_all_done)))
                .setContentText(progress)
        } else if (cardioDone > 0) {
            b.setContentTitle(gap(context.getString(R.string.live_cardio_done)))
                .setContentText(context.resources.getQuantityString(R.plurals.live_cardio_blocks, cardioDone, cardioDone))
        } else {
            b.setContentTitle(gap(workoutTitle))
                .setContentText(context.getString(R.string.live_ready))
        }

        val segments = p.optJSONArray("segments")
        if (total > 0 && segments != null && segments.length() > 0) {
            // One segment per exercise; the one the next set belongs to is accent-colored ("you are here"),
            // the others keep the system color (filled = done, faded = still to come).
            val current = if (p.isNull("current")) -1 else p.optInt("current", -1)
            val accent = WidgetLook.color(context, R.color.app_accent)
            val style = NotificationCompat.ProgressStyle().setStyledByProgress(true).setProgress(done)
            for (i in 0 until segments.length()) {
                val n = segments.optInt(i)
                if (n <= 0) continue
                val segment = NotificationCompat.ProgressStyle.Segment(n)
                if (i == current) segment.setColor(accent)
                style.addProgressSegment(segment)
            }
            b.setStyle(style)
            b.setProgress(total, done, false) // bar on Android 15 and older
        }
        return b.build()
    }

    private fun render(context: Context) {
        val n = build(context) ?: return
        try {
            NotificationManagerCompat.from(context).notify(ID, n)
        } catch (e: SecurityException) {
            // Notification permission revoked meanwhile.
        }
    }

    /**
     * Samsung draws the workout timer right after the title with no space; two em spaces keep them apart.
     * Invisible where the timer is not shown (Now Bar).
     */
    private fun gap(title: String) = title + "\u2003\u2003"

    private fun clock(seconds: Long): String {
        val h = seconds / 3600
        val m = (seconds % 3600) / 60
        val s = seconds % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
    }

    private fun vibrate(context: Context) {
        val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        } ?: return
        // Same rhythm as the app's own rest-over buzz (RestTimerBar.tsx).
        val pattern = longArrayOf(0, 200, 100, 200)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(pattern, -1)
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
