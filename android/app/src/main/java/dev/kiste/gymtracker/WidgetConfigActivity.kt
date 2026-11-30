package dev.kiste.gymtracker

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.RadioGroup
import android.widget.SeekBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/**
 * Settings of one home-screen widget ("Last workout" or "Activity"): theme (System / Light / Dark) and background transparency, with a live
 * preview. The launcher opens it when the widget is added and, on Android 12+, from the widget's long-press menu
 * (widgetFeatures="reconfigurable"). Cancel while adding removes the new widget again (launcher behavior).
 */
class WidgetConfigActivity : AppCompatActivity() {

    private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    private lateinit var settings: WidgetSettings
    private lateinit var preview: FrameLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        widgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        // Backing out counts as "cancel" until Save.
        setResult(RESULT_CANCELED, resultIntent())
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        setContentView(R.layout.activity_widget_config)
        settings = WidgetSettings.load(this, widgetId)
        preview = findViewById(R.id.config_preview)

        val theme = findViewById<RadioGroup>(R.id.config_theme)
        theme.check(
            when (settings.theme) {
                WidgetSettings.Theme.SYSTEM -> R.id.config_theme_system
                WidgetSettings.Theme.LIGHT -> R.id.config_theme_light
                WidgetSettings.Theme.DARK -> R.id.config_theme_dark
            },
        )
        theme.setOnCheckedChangeListener { _, checked ->
            val picked = when (checked) {
                R.id.config_theme_light -> WidgetSettings.Theme.LIGHT
                R.id.config_theme_dark -> WidgetSettings.Theme.DARK
                else -> WidgetSettings.Theme.SYSTEM
            }
            settings = settings.copy(theme = picked)
            renderPreview()
        }

        val value = findViewById<TextView>(R.id.config_transparency_value)
        val seek = findViewById<SeekBar>(R.id.config_transparency)
        seek.progress = settings.transparency / STEP
        value.text = getString(R.string.widget_percent, settings.transparency)
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                settings = settings.copy(transparency = progress * STEP)
                value.text = getString(R.string.widget_percent, settings.transparency)
                renderPreview()
            }

            override fun onStartTrackingTouch(bar: SeekBar) {}
            override fun onStopTrackingTouch(bar: SeekBar) {}
        })

        val style = findViewById<RadioGroup>(R.id.config_style)
        style.check(if (settings.glass) R.id.config_style_glass else R.id.config_style_standard)
        style.setOnCheckedChangeListener { _, checked ->
            settings = settings.copy(glass = checked == R.id.config_style_glass)
            renderPreview()
        }

        // Only Android 12+ launchers offer "reconfigure" in the widget's menu.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) findViewById<View>(R.id.config_hint).visibility = View.GONE

        findViewById<Button>(R.id.config_cancel).setOnClickListener { finish() }
        findViewById<Button>(R.id.config_save).setOnClickListener {
            WidgetSettings.save(this, widgetId, settings)
            val manager = AppWidgetManager.getInstance(this)
            if (isHeatmap) HeatmapWidget.update(this, manager, widgetId)
            else LastWorkoutWidget.update(this, manager, widgetId)
            setResult(RESULT_OK, resultIntent())
            finish()
        }

        // Draw the preview once the dialog has its size, and again if it changes (rotation, split screen).
        preview.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
            if (r - l != or - ol || b - t != ob - ot) preview.post { renderPreview() }
        }
    }

    /** Both widget kinds share this screen; the preview and redraw go to the one being configured. */
    private val isHeatmap by lazy {
        AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId)?.provider?.className == HeatmapWidget::class.java.name
    }

    private fun resultIntent() = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)

    /** Inflates the real widget RemoteViews at the preview's size (in dp) into the preview frame. */
    private fun renderPreview() {
        val density = resources.displayMetrics.density
        val width = (preview.width - preview.paddingLeft - preview.paddingRight) / density
        val height = (preview.height - preview.paddingTop - preview.paddingBottom) / density
        if (width <= 0f || height <= 0f) return
        preview.removeAllViews()
        try {
            val views = if (isHeatmap) HeatmapWidget.preview(this, settings, width, height)
            else LastWorkoutWidget.preview(this, settings, width, height)
            preview.addView(views.apply(this, preview))
        } catch (e: Exception) {
            // A preview is a nicety; never let it block saving the settings.
        }
    }

    private companion object {
        /** Seek bar steps of 5 %. */
        const val STEP = 5
    }
}
