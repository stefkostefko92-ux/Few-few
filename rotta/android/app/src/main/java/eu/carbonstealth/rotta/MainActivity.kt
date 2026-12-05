package eu.carbonstealth.rotta

import kotlinx.coroutines.launch
import androidx.lifecycle.lifecycleScope
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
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
import eu.carbonstealth.rotta.notify.AndroidNotifier
import eu.carbonstealth.rotta.notify.AppVisibility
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            setRecentsScreenshotEnabled(false)
        } else {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        val reduceMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        openFrom(intent)
        setContent {
            val mode by graph.state.theme.collectAsStateWithLifecycle()
            val colors = mode.resolve(isSystemInDarkTheme())
            LaunchedEffect(colors) { applyTheme(colors) }
            CompositionLocalProvider(LocalReduceMotion provides reduceMotion) { RottaRoot(graph) }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        openFrom(intent)
    }

    /** A tapped notification opens the chat or the day (android/SPEC inv. 34). */
    private fun openFrom(intent: android.content.Intent?) {
        val target = intent?.getStringExtra(AndroidNotifier.EXTRA_OPEN)
            ?.let(AndroidNotifier::knownTarget) ?: return
        (application as RottaApp).graph.openTarget.value = target
    }

    /** No system notifications while the app is on screen: the screen shows the change itself (inv. 34). */
    override fun onStart() {
        super.onStart()
        AppVisibility.foreground = true
        val graph = (application as RottaApp).graph
        // A new version from our server (android/SPEC inv. 41); never in the demo.
        if (!graph.state.demo.value && graph.state.identity.value != null) lifecycleScope.launch { graph.updates.checkIfDue() }
    }

    override fun onStop() {
        AppVisibility.foreground = false
        super.onStop()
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
