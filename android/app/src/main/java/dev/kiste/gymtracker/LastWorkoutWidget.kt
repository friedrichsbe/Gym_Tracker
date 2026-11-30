package dev.kiste.gymtracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.text.format.DateUtils
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlin.math.roundToLong

/**
 * Home-screen widget "Last workout" (classic AppWidgetProvider + RemoteViews, no Glance/Compose).
 * Data comes from the web app via WidgetBridgePlugin as JSON (see src/native/widgetPayload.ts, v = 1 or 2).
 * Relative date, "this week" and the streak are computed here at every redraw; updatePeriodMillis keeps them fresh.
 * Look (theme, background transparency) is per widget: WidgetSettings, edited in WidgetConfigActivity.
 *
 * Layouts by size: widget_compact (one row), widget_medium (narrow; grows an exercise list and a week line with
 * height), widget_wide (4x2 and up: summary | exercise list, stats + week numbers across the bottom).
 */
class LastWorkoutWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        update(context, manager, id)
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        WidgetSettings.remove(context, ids)
    }

    private data class Exercise(val name: String, val sets: Int)

    private data class Workout(
        val name: String,
        val endedAt: Long,
        val durationSeconds: Long?,
        val sets: Int,
        val exercises: Int,
        val volume: Long?,
        val unit: String?,
        val exerciseList: List<Exercise>,
        /** Monday "yyyy-MM-dd" -> workouts that week; empty for v1 payloads. */
        val weeks: Map<String, Int>,
    )

    private enum class Kind { COMPACT, MEDIUM, WIDE }

    /** What a size shows. [rows]: exercise-list lines (0 = none, the "+N more" line included). */
    private data class Spec(val kind: Kind, val meta: Boolean = false, val rows: Int = 0, val footer: Boolean = false)

    private class Palette(val text: Int, val text2: Int, val muted: Int, val accentText: Int, val border: Int)

    companion object {
        private const val PREFS = "gym_tracker_widgets"
        private const val KEY_LAST_WORKOUT = "last_workout"

        private val EX_ROWS = intArrayOf(
            R.id.widget_ex_row_1, R.id.widget_ex_row_2, R.id.widget_ex_row_3,
            R.id.widget_ex_row_4, R.id.widget_ex_row_5, R.id.widget_ex_row_6,
        )
        private val EX_NAMES = intArrayOf(
            R.id.widget_ex_name_1, R.id.widget_ex_name_2, R.id.widget_ex_name_3,
            R.id.widget_ex_name_4, R.id.widget_ex_name_5, R.id.widget_ex_name_6,
        )
        private val EX_SETS = intArrayOf(
            R.id.widget_ex_sets_1, R.id.widget_ex_sets_2, R.id.widget_ex_sets_3,
            R.id.widget_ex_sets_4, R.id.widget_ex_sets_5, R.id.widget_ex_sets_6,
        )
        private val TEXT_IDS = intArrayOf(
            R.id.widget_title, R.id.widget_sets_value, R.id.widget_volume_value, R.id.widget_duration_value,
            R.id.widget_week_value, R.id.widget_streak_value, *EX_NAMES,
        )
        private val TEXT2_IDS = intArrayOf(R.id.widget_subtitle, R.id.widget_meta, R.id.widget_footer)
        private val MUTED_IDS = intArrayOf(
            R.id.widget_label, R.id.widget_sets_label, R.id.widget_volume_label, R.id.widget_duration_label,
            R.id.widget_week_label, R.id.widget_streak_label, R.id.widget_ex_more, *EX_SETS,
        )

        fun store(context: Context, json: String?) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
                if (json == null) remove(KEY_LAST_WORKOUT) else putString(KEY_LAST_WORKOUT, json)
            }.apply()
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, LastWorkoutWidget::class.java))
            ids.forEach { update(context, manager, it) }
        }

        fun update(context: Context, manager: AppWidgetManager, id: Int) {
            manager.updateAppWidget(id, views(context, WidgetSettings.load(context, id), manager.getAppWidgetOptions(id)))
        }

        /** The widget at one fixed size, for the live preview in WidgetConfigActivity. */
        fun preview(context: Context, settings: WidgetSettings, widthDp: Float, heightDp: Float): RemoteViews =
            build(context, load(context), settings, specFor(widthDp, heightDp))

        private fun load(context: Context): Workout? {
            val json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_LAST_WORKOUT, null) ?: return null
            return try {
                val o = JSONObject(json)
                if (o.optInt("v") !in 1..2) return null
                val list = o.optJSONArray("exerciseList")
                val weeks = o.optJSONObject("weeks")
                Workout(
                    name = o.optString("name", "Workout"),
                    endedAt = o.getLong("endedAt"),
                    durationSeconds = if (o.isNull("durationSeconds")) null else o.optLong("durationSeconds"),
                    sets = o.optInt("sets"),
                    exercises = o.optInt("exercises"),
                    volume = if (o.isNull("volume")) null else o.optLong("volume"),
                    unit = if (o.isNull("unit")) null else o.optString("unit"),
                    exerciseList = if (list == null) emptyList() else (0 until list.length()).mapNotNull { i ->
                        list.optJSONObject(i)?.let { Exercise(it.optString("name"), it.optInt("sets")) }
                    },
                    weeks = weeks?.keys()?.asSequence()?.associateWith { weeks.optInt(it) } ?: emptyMap(),
                )
            } catch (e: Exception) {
                null
            }
        }

        // ---- Sizes ---------------------------------------------------------------------------------------------

        /** Rough heights (dp) of the fixed parts, used to fit as many exercise lines as the widget has room for. */
        private const val ROW_DP = 19f

        private fun specFor(widthDp: Float, heightDp: Float): Spec = when {
            heightDp < 100f -> Spec(Kind.COMPACT, meta = widthDp >= 250f)
            widthDp >= 250f -> Spec(Kind.WIDE, rows = ((heightDp - 74f) / ROW_DP).toInt().coerceIn(1, EX_ROWS.size))
            else -> Spec(
                Kind.MEDIUM,
                rows = if (heightDp < 200f) 0 else ((heightDp - 160f) / ROW_DP).toInt().coerceIn(2, EX_ROWS.size),
                footer = heightDp >= 150f,
            )
        }

        /**
         * Android 12+: one RemoteViews per size, the launcher picks the largest that fits (and switches on resize
         * without asking us). Older: we pick from the reported size (portrait: min width x max height).
         */
        private val SIZES = listOf(
            SizeF(110f, 40f), SizeF(250f, 40f),
            SizeF(110f, 100f), SizeF(110f, 150f), SizeF(110f, 200f), SizeF(110f, 240f), SizeF(110f, 280f),
            SizeF(250f, 100f), SizeF(250f, 130f), SizeF(250f, 150f), SizeF(250f, 170f), SizeF(250f, 190f),
        )

        private fun views(context: Context, settings: WidgetSettings, options: Bundle?): RemoteViews {
            val workout = load(context)
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(SIZES.associateWith { build(context, workout, settings, specFor(it.width, it.height)) })
            } else {
                val w = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)?.takeIf { it > 0 } ?: 250
                val h = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)?.takeIf { it > 0 } ?: 110
                build(context, workout, settings, specFor(w.toFloat(), h.toFloat()))
            }
        }

        // ---- Rendering -----------------------------------------------------------------------------------------

        private fun build(context: Context, workout: Workout?, settings: WidgetSettings, spec: Spec): RemoteViews {
            val layout = when (spec.kind) {
                Kind.COMPACT -> R.layout.widget_compact
                Kind.MEDIUM -> R.layout.widget_medium
                Kind.WIDE -> R.layout.widget_wide
            }
            val v = RemoteViews(context.packageName, layout)
            v.setOnClickPendingIntent(R.id.widget_root, openApp(context))
            applyLook(context, v, settings)
            if (workout == null) {
                v.setTextViewText(R.id.widget_date, "")
                v.setTextViewText(R.id.widget_title, context.getString(R.string.widget_empty_title))
                v.setTextViewText(R.id.widget_subtitle, context.getString(R.string.widget_empty_subtitle))
                v.setViewVisibility(R.id.widget_subtitle, View.VISIBLE)
                return v
            }
            val res = context.resources
            val numbers = NumberFormat.getIntegerInstance()
            val volume = workout.volume?.let { "${numbers.format(it)} ${workout.unit ?: ""}".trim() }
            val duration = workout.durationSeconds?.let { duration(context, it) }

            v.setTextViewText(
                R.id.widget_date,
                DateUtils.getRelativeTimeSpanString(workout.endedAt, System.currentTimeMillis(), DateUtils.DAY_IN_MILLIS),
            )
            v.setTextViewText(R.id.widget_title, workout.name)
            v.setViewVisibility(R.id.widget_subtitle, View.GONE)

            if (spec.kind == Kind.COMPACT) {
                if (spec.meta) {
                    val parts = listOfNotNull(
                        res.getQuantityString(R.plurals.widget_sets_count, workout.sets, workout.sets),
                        duration,
                    )
                    v.setTextViewText(R.id.widget_meta, parts.joinToString(" · "))
                    v.setViewVisibility(R.id.widget_meta, View.VISIBLE)
                }
                return v
            }

            v.setViewVisibility(R.id.widget_stats, View.VISIBLE)
            v.setTextViewText(R.id.widget_sets_value, numbers.format(workout.sets))
            v.setTextViewText(R.id.widget_volume_value, volume ?: "–")
            v.setTextViewText(R.id.widget_duration_value, duration ?: "–")

            val hasWeeks = workout.weeks.isNotEmpty()
            val (thisWeek, streak) = weekNumbers(workout.weeks)
            if (spec.kind == Kind.WIDE) {
                v.setTextViewText(R.id.widget_week_value, if (hasWeeks) numbers.format(thisWeek) else "–")
                v.setTextViewText(
                    R.id.widget_streak_value,
                    if (hasWeeks) context.getString(R.string.widget_weeks_short, streak) else "–",
                )
                if (workout.exerciseList.isEmpty()) {
                    // Old payload without the list: say how many there were instead.
                    v.setTextViewText(
                        R.id.widget_subtitle,
                        res.getQuantityString(R.plurals.widget_exercises_count, workout.exercises, workout.exercises),
                    )
                    v.setViewVisibility(R.id.widget_subtitle, View.VISIBLE)
                }
            }
            if (spec.footer && hasWeeks) {
                val parts = mutableListOf(res.getQuantityString(R.plurals.widget_footer_week, thisWeek, thisWeek))
                if (streak > 0) parts += res.getQuantityString(R.plurals.widget_footer_streak, streak, streak)
                v.setTextViewText(R.id.widget_footer, parts.joinToString(" · "))
                v.setViewVisibility(R.id.widget_footer, View.VISIBLE)
            }
            if (spec.rows > 0 && workout.exerciseList.isNotEmpty()) bindExercises(context, v, workout, spec.rows)
            return v
        }

        private fun bindExercises(context: Context, v: RemoteViews, workout: Workout, rows: Int) {
            val total = maxOf(workout.exercises, workout.exerciseList.size)
            val shown = if (total <= rows) workout.exerciseList.take(rows) else workout.exerciseList.take(rows - 1)
            shown.forEachIndexed { i, e ->
                v.setTextViewText(EX_NAMES[i], e.name)
                v.setTextViewText(
                    EX_SETS[i],
                    context.resources.getQuantityString(R.plurals.widget_sets_count, e.sets, e.sets),
                )
                v.setViewVisibility(EX_ROWS[i], View.VISIBLE)
            }
            val more = total - shown.size
            if (more > 0) {
                v.setTextViewText(R.id.widget_ex_more, context.getString(R.string.widget_more, more))
                v.setViewVisibility(R.id.widget_ex_more, View.VISIBLE)
            }
            v.setViewVisibility(R.id.widget_exercises, View.VISIBLE)
            v.setViewVisibility(R.id.widget_divider, View.VISIBLE)
        }

        /**
         * Workouts in the running week, and the weeks in a row with at least one workout (the streak trophies' rule:
         * the running week extends the streak once it has a workout, but never breaks it).
         */
        private fun weekNumbers(weeks: Map<String, Int>): Pair<Int, Int> {
            val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 12) // noon: adding whole weeks never trips over DST
                val sinceMonday = (get(Calendar.DAY_OF_WEEK) + 5) % 7
                add(Calendar.DAY_OF_YEAR, -sinceMonday)
            }
            val thisWeek = weeks[format.format(cal.time)] ?: 0
            var streak = if (thisWeek > 0) 1 else 0
            while (true) {
                cal.add(Calendar.DAY_OF_YEAR, -7)
                if ((weeks[format.format(cal.time)] ?: 0) <= 0) break
                streak++
            }
            return thisWeek to streak
        }

        /** Card drawable + opacity; fixed themes also recolor the texts (System keeps the night-aware defaults). */
        private fun applyLook(context: Context, v: RemoteViews, settings: WidgetSettings) {
            val (background, palette) = when (settings.theme) {
                WidgetSettings.Theme.SYSTEM -> R.drawable.widget_bg to null
                WidgetSettings.Theme.LIGHT -> R.drawable.widget_bg_light to Palette(
                    color(context, R.color.widget_light_text), color(context, R.color.widget_light_text_2),
                    color(context, R.color.widget_light_muted), color(context, R.color.widget_light_accent_text),
                    color(context, R.color.widget_light_border),
                )
                WidgetSettings.Theme.DARK -> R.drawable.widget_bg_dark to Palette(
                    color(context, R.color.widget_dark_text), color(context, R.color.widget_dark_text_2),
                    color(context, R.color.widget_dark_muted), color(context, R.color.widget_dark_accent_text),
                    color(context, R.color.widget_dark_border),
                )
            }
            v.setImageViewResource(R.id.widget_bg, background)
            v.setInt(R.id.widget_bg, "setImageAlpha", settings.backgroundAlpha)
            if (palette == null) return
            TEXT_IDS.forEach { v.setTextColor(it, palette.text) }
            TEXT2_IDS.forEach { v.setTextColor(it, palette.text2) }
            MUTED_IDS.forEach { v.setTextColor(it, palette.muted) }
            v.setTextColor(R.id.widget_date, palette.accentText)
            v.setInt(R.id.widget_divider, "setBackgroundColor", palette.border)
        }

        private fun color(context: Context, id: Int) = ContextCompat.getColor(context, id)

        private fun duration(context: Context, seconds: Long): String {
            val minutes = (seconds / 60.0).roundToLong()
            return if (minutes < 60) context.getString(R.string.widget_minutes, minutes)
            else context.getString(R.string.widget_hours_minutes, minutes / 60, minutes % 60)
        }

        private fun openApp(context: Context): PendingIntent {
            val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?: Intent(context, MainActivity::class.java)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
            return PendingIntent.getActivity(
                context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
    }
}
