package eu.carbonstealth.rotta

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.drawable.toDrawable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.ui.RottaRoot
import eu.carbonstealth.rotta.ui.components.LocalReduceMotion
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaColors

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        val graph = (application as RottaApp).graph
        val systemDark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        // The first frame is already in the driver's theme: palette, window and bar icons (android/SPEC inv. 32).
        applyTheme(graph.state.theme.value.resolve(systemDark))
        super.onCreate(savedInstanceState)
        // Addresses, signatures and amounts stay out of the recent-apps thumbnail (android/SPEC inv. 6a).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
        val reduceMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        setContent {
            val mode by graph.state.theme.collectAsStateWithLifecycle()
            val colors = mode.resolve(isSystemInDarkTheme())
            LaunchedEffect(colors) { applyTheme(colors) }
            CompositionLocalProvider(LocalReduceMotion provides reduceMotion) { RottaRoot(graph) }
        }
    }

    /** Dark icons on the light map, light icons on the night map; the bars stay transparent over the map. */
    private fun applyTheme(colors: RottaColors) {
        Palette.colors = colors
        val bars = if (colors.isLight) {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        } else {
            SystemBarStyle.dark(Color.TRANSPARENT)
        }
        enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
        window.setBackgroundDrawable(colors.night.toArgb().toDrawable())
    }
}
