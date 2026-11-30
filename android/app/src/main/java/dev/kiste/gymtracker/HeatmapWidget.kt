package dev.kiste.gymtracker

import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Home-screen widget "Activity": training days of the last weeks as a heatmap (weeks as columns, Monday on top),
 * colored like the Progress calendar. Data: src/native/widgetPayload.ts (HeatmapPayload, v = 1) via
 * WidgetBridgePlugin; which day is "today" is decided here at every redraw, so the grid moves on by itself.
 * Built from views (one ImageView per day), not a bitmap: crisp at any size, and "System" follows dark mode.
 */
class HeatmapWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        update(context, manager, id)
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        WidgetSettings.remove(context, ids)
    }

    /** "yyyy-MM-dd" -> (level 1..4, workouts). */
    private class Day(val level: Int, val workouts: Int)

    private data class Spec(val columns: Int, val header: Boolean, val footer: Boolean, val tight: Boolean)

    companion object {
        private const val PREFS = "gym_tracker_widgets"
        private const val KEY_HEATMAP = "heatmap"
        private const val COLUMNS = 26
        private const val ROWS = 7

        /** Cell alpha per level (0 = no workout); the hue is the accent, or a neutral tone for level 0. */
        private val LEVEL_ALPHA = intArrayOf(30, 95, 145, 205, 255)
        private const val ACCENT = 0xFFE9743F.toInt()
        private const val NEUTRAL_LIGHT = 0xFF14161A.toInt()
        private const val NEUTRAL_DARK = Color.WHITE

        fun store(context: Context, json: String?) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
                if (json == null) remove(KEY_HEATMAP) else putString(KEY_HEATMAP, json)
            }.apply()
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            manager.getAppWidgetIds(ComponentName(context, HeatmapWidget::class.java))
                .forEach { update(context, manager, it) }
        }

        fun update(context: Context, manager: AppWidgetManager, id: Int) {
            manager.updateAppWidget(id, views(context, WidgetSettings.load(context, id), manager.getAppWidgetOptions(id)))
        }

        /** The widget at one fixed size, for the live preview in WidgetConfigActivity. */
        fun preview(context: Context, settings: WidgetSettings, widthDp: Float, heightDp: Float): RemoteViews =
            build(context, load(context), settings, specFor(widthDp, heightDp))

        private fun load(context: Context): Map<String, Day> {
            val json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_HEATMAP, null) ?: return emptyMap()
            return try {
                val o = JSONObject(json)
                if (o.optInt("v") != 1) return emptyMap()
                val days = o.optJSONObject("days") ?: return emptyMap()
                days.keys().asSequence().mapNotNull { key ->
                    days.optJSONArray(key)?.let { key to Day(it.optInt(0), it.optInt(1)) }
                }.toMap()
            } catch (e: Exception) {
                emptyMap()
            }
        }

        // ---- Sizes ---------------------------------------------------------------------------------------------

        /** As many weeks as fit with roughly square cells. */
        private fun specFor(widthDp: Float, heightDp: Float): Spec {
            val tight = heightDp < 100f
            val header = !tight
            val footer = heightDp >= 150f
            val gridW = widthDp - if (tight) 20f else 32f
            val gridH = heightDp - (if (tight) 12f else 24f) - (if (header) 22f else 0f) - (if (footer) 22f else 0f)
            val cell = (gridH / ROWS).coerceAtLeast(4f)
            return Spec((gridW / cell).roundToInt().coerceIn(4, COLUMNS), header, footer, tight)
        }

        private val SIZES = listOf(110f, 180f, 250f, 320f).flatMap { w ->
            listOf(40f, 100f, 150f).map { h -> SizeF(w, h) }
        }

        private fun views(context: Context, settings: WidgetSettings, options: Bundle?): RemoteViews {
            val days = load(context)
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                RemoteViews(SIZES.associateWith { build(context, days, settings, specFor(it.width, it.height)) })
            } else {
                val w = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)?.takeIf { it > 0 } ?: 250
                val h = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)?.takeIf { it > 0 } ?: 110
                build(context, days, settings, specFor(w.toFloat(), h.toFloat()))
            }
        }

        // ---- Rendering -----------------------------------------------------------------------------------------

        private var cellIds: Array<IntArray>? = null
        private var columnIds: IntArray? = null

        /** R.id.heat_c{c}_r{r}: generated layout, looked up once by name instead of 182 hand-written constants. */
        @SuppressLint("DiscouragedApi")
        private fun ids(context: Context): Pair<IntArray, Array<IntArray>> {
            val res = context.resources
            val pkg = context.packageName
            val cols = columnIds ?: IntArray(COLUMNS) { res.getIdentifier("heat_col_$it", "id", pkg) }.also { columnIds = it }
            val cells = cellIds ?: Array(COLUMNS) { c -> IntArray(ROWS) { r -> res.getIdentifier("heat_c${c}_r$r", "id", pkg) } }
                .also { cellIds = it }
            return cols to cells
        }

        private fun build(context: Context, days: Map<String, Day>, settings: WidgetSettings, spec: Spec): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.widget_heatmap)
            v.setOnClickPendingIntent(R.id.widget_root, WidgetLook.openApp(context))
            WidgetLook.applyCard(v, settings)
            val palette = WidgetLook.palette(context, settings.theme)
            if (palette != null) {
                v.setTextColor(R.id.widget_label, palette.muted)
                v.setTextColor(R.id.widget_date, palette.accentText)
                v.setTextColor(R.id.widget_footer, palette.text2)
            }
            if (spec.tight) {
                val d = context.resources.displayMetrics.density
                v.setViewPadding(R.id.widget_content, (10 * d).toInt(), (6 * d).toInt(), (10 * d).toInt(), (6 * d).toInt())
            }
            v.setViewVisibility(R.id.heat_header, if (spec.header) View.VISIBLE else View.GONE)

            val (columns, cells) = ids(context)
            val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            val today = format.format(Calendar.getInstance().time)
            // Monday of the oldest shown week, at noon so whole-day steps never trip over DST.
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 12)
                add(Calendar.DAY_OF_YEAR, -((get(Calendar.DAY_OF_WEEK) + 5) % 7) - 7 * (spec.columns - 1))
            }
            val firstShown = COLUMNS - spec.columns
            var workouts = 0
            for (c in 0 until COLUMNS) {
                if (c < firstShown) {
                    v.setViewVisibility(columns[c], View.GONE)
                    continue
                }
                v.setViewVisibility(columns[c], View.VISIBLE)
                for (r in 0 until ROWS) {
                    val key = format.format(cal.time)
                    val cell = cells[c][r]
                    val day = days[key]
                    when {
                        key > today -> v.setInt(cell, "setImageAlpha", 0)
                        day != null && day.level > 0 -> {
                            workouts += day.workouts
                            v.setInt(cell, "setColorFilter", ACCENT)
                            v.setInt(cell, "setImageAlpha", LEVEL_ALPHA[day.level.coerceIn(1, 4)])
                        }
                        else -> {
                            setNeutral(context, v, cell, settings.theme)
                            v.setInt(cell, "setImageAlpha", LEVEL_ALPHA[0])
                        }
                    }
                    cal.add(Calendar.DAY_OF_YEAR, 1)
                }
            }

            val res = context.resources
            val (thisWeek, streak) = weekNumbers(days)
            v.setTextViewText(
                R.id.widget_date,
                if (days.isEmpty()) "" else res.getQuantityString(R.plurals.widget_heatmap_week, thisWeek, thisWeek),
            )
            if (spec.footer) {
                val parts = mutableListOf(
                    if (days.isEmpty()) context.getString(R.string.widget_empty_subtitle)
                    else res.getQuantityString(R.plurals.widget_heatmap_total, workouts, workouts, spec.columns),
                )
                if (streak > 0) parts += res.getQuantityString(R.plurals.widget_footer_streak, streak, streak)
                v.setTextViewText(R.id.widget_footer, parts.joinToString(" · "))
                v.setViewVisibility(R.id.widget_footer, View.VISIBLE)
            }
            return v
        }

        /** Empty-day hue: fixed per theme; "System" lets Android 12+ pick per night mode at display time. */
        private fun setNeutral(context: Context, v: RemoteViews, cell: Int, theme: WidgetSettings.Theme) {
            when {
                theme == WidgetSettings.Theme.LIGHT -> v.setInt(cell, "setColorFilter", NEUTRAL_LIGHT)
                theme == WidgetSettings.Theme.DARK -> v.setInt(cell, "setColorFilter", NEUTRAL_DARK)
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
                    v.setColorInt(cell, "setColorFilter", NEUTRAL_LIGHT, NEUTRAL_DARK)
                else -> v.setInt(
                    cell, "setColorFilter", if (WidgetLook.systemIsDark(context)) NEUTRAL_DARK else NEUTRAL_LIGHT,
                )
            }
        }

        /** Workouts this week, and weeks in a row with a workout (running week extends, never breaks it). */
        private fun weekNumbers(days: Map<String, Day>): Pair<Int, Int> {
            val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, 12)
                add(Calendar.DAY_OF_YEAR, -((get(Calendar.DAY_OF_WEEK) + 5) % 7))
            }
            fun weekTotal(): Int {
                val start = cal.clone() as Calendar
                var n = 0
                repeat(7) {
                    n += days[format.format(start.time)]?.workouts ?: 0
                    start.add(Calendar.DAY_OF_YEAR, 1)
                }
                return n
            }
            val thisWeek = weekTotal()
            var streak = if (thisWeek > 0) 1 else 0
            while (true) {
                cal.add(Calendar.DAY_OF_YEAR, -7)
                if (weekTotal() <= 0) break
                streak++
            }
            return thisWeek to streak
        }
    }
}
