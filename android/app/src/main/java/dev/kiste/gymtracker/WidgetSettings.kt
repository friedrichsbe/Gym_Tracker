package dev.kiste.gymtracker

import android.content.Context

/** Per-widget look, chosen in WidgetConfigActivity when the widget is added or reconfigured. */
data class WidgetSettings(
    val theme: Theme = Theme.SYSTEM,
    /** Background transparency in percent: 0 = opaque card, 100 = no card at all. */
    val transparency: Int = 0,
    /** Frosted-glass look: milky tint, sheen and a light edge; stays readable on busy wallpapers. */
    val glass: Boolean = false,
) {
    enum class Theme { SYSTEM, LIGHT, DARK }

    /**
     * ImageView alpha (0..255) of the card for this transparency. Glass never goes below about 45 % opacity:
     * the frosting is what keeps the text readable (real blur of the wallpaper is not possible for widgets).
     */
    val backgroundAlpha: Int get() {
        val t = transparency.coerceIn(0, 100)
        val opacity = if (glass) 100 - t * 55 / 100 else 100 - t
        return (opacity * 255 + 50) / 100
    }

    companion object {
        private const val PREFS = "gym_tracker_widget_settings"
        private fun themeKey(id: Int) = "theme_$id"
        private fun transparencyKey(id: Int) = "transparency_$id"
        private fun glassKey(id: Int) = "glass_$id"

        fun load(context: Context, widgetId: Int): WidgetSettings {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val theme = prefs.getString(themeKey(widgetId), null)
                ?.let { name -> Theme.entries.firstOrNull { it.name == name } } ?: Theme.SYSTEM
            return WidgetSettings(
                theme,
                prefs.getInt(transparencyKey(widgetId), 0).coerceIn(0, 100),
                prefs.getBoolean(glassKey(widgetId), false),
            )
        }

        fun save(context: Context, widgetId: Int, settings: WidgetSettings) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(themeKey(widgetId), settings.theme.name)
                .putInt(transparencyKey(widgetId), settings.transparency.coerceIn(0, 100))
                .putBoolean(glassKey(widgetId), settings.glass)
                .apply()
        }

        fun remove(context: Context, widgetIds: IntArray) {
            val edit = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            widgetIds.forEach { edit.remove(themeKey(it)).remove(transparencyKey(it)).remove(glassKey(it)) }
            edit.apply()
        }
    }
}
