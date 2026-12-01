package eu.carbonstealth.rotta

import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.runtime.CompositionLocalProvider
import eu.carbonstealth.rotta.ui.RottaRoot
import eu.carbonstealth.rotta.ui.components.LocalReduceMotion

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        // Addresses, signatures and amounts stay out of the recent-apps thumbnail (android/SPEC inv. 6a).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
        val reduceMotion = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        val graph = (application as RottaApp).graph
        setContent {
            CompositionLocalProvider(LocalReduceMotion provides reduceMotion) { RottaRoot(graph) }
        }
    }
}
