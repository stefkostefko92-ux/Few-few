package eu.carbonstealth.rotta.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.MapStop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RouteMap

/** True when the phone's animations are off: the map's pulse and transitions stop (android/SPEC inv. 27). */
val LocalReduceMotion = staticCompositionLocalOf { false }

/** Every screen sits on the night map; the glass on top blurs it. Its dialogs are drawn over it ([DialogHost]). */
@Composable
fun MapScreen(stops: List<MapStop>, seed: Int, dim: Float = 0f, content: @Composable BoxScope.() -> Unit) {
    val haze = rememberHazeState()
    val dialogs = remember { DialogHost() }
    Box(Modifier.fillMaxSize().background(Palette.Night)) {
        RouteMap(stops, seed, Modifier.fillMaxSize().hazeSource(haze), dim, animate = !LocalReduceMotion.current)
        CompositionLocalProvider(LocalBackdrop provides haze, LocalDialogHost provides dialogs) {
            // An open dialog is modal: TalkBack does not reach the screen under it (inv. 26).
            val under = if (dialogs.anyOpen) Modifier.clearAndSetSemantics {} else Modifier
            Box(Modifier.fillMaxSize().safeDrawingPadding().then(under), content = content)
            Box(Modifier.fillMaxSize().safeDrawingPadding()) { dialogs.Layer() }
        }
    }
}
