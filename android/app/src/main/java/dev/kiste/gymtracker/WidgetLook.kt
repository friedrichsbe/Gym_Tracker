package dev.kiste.gymtracker

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.widget.RemoteViews
import androidx.core.content.ContextCompat

/** Shared look of the home-screen widgets: card background, transparency, text palettes, tap to open the app. */
object WidgetLook {

    class Palette(val text: Int, val text2: Int, val muted: Int, val accentText: Int, val border: Int)

    /** Fixed-theme palette; null for "System" (the layouts' night-aware default colors stay). */
    fun palette(context: Context, theme: WidgetSettings.Theme): Palette? = when (theme) {
        WidgetSettings.Theme.SYSTEM -> null
        WidgetSettings.Theme.LIGHT -> Palette(
            color(context, R.color.widget_light_text), color(context, R.color.widget_light_text_2),
            color(context, R.color.widget_light_muted), color(context, R.color.widget_light_accent_text),
            color(context, R.color.widget_light_border),
        )
        WidgetSettings.Theme.DARK -> Palette(
            color(context, R.color.widget_dark_text), color(context, R.color.widget_dark_text_2),
            color(context, R.color.widget_dark_muted), color(context, R.color.widget_dark_accent_text),
            color(context, R.color.widget_dark_border),
        )
    }

    /** Card drawable for theme and style (clear / glass) and its opacity, on the layout's `widget_bg` ImageView. */
    fun applyCard(v: RemoteViews, settings: WidgetSettings) {
        v.setImageViewResource(
            R.id.widget_bg,
            when (settings.theme) {
                WidgetSettings.Theme.SYSTEM -> if (settings.glass) R.drawable.widget_glass else R.drawable.widget_bg
                WidgetSettings.Theme.LIGHT -> if (settings.glass) R.drawable.widget_glass_light else R.drawable.widget_bg_light
                WidgetSettings.Theme.DARK -> if (settings.glass) R.drawable.widget_glass_dark else R.drawable.widget_bg_dark
            },
        )
        v.setInt(R.id.widget_bg, "setImageAlpha", settings.backgroundAlpha)
    }

    /** Whether the system is in dark mode right now (for colors that cannot follow it by themselves). */
    fun systemIsDark(context: Context): Boolean =
        context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    fun color(context: Context, id: Int) = ContextCompat.getColor(context, id)

    fun openApp(context: Context): PendingIntent {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: Intent(context, MainActivity::class.java)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        return PendingIntent.getActivity(
            context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
