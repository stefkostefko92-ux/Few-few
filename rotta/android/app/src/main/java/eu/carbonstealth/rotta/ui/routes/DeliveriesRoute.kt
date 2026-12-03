package eu.carbonstealth.rotta.ui.routes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.deliveries.DeliveriesContent
import eu.carbonstealth.rotta.ui.deliveries.DeliveriesUi
import eu.carbonstealth.rotta.ui.deliveries.ROME
import kotlinx.coroutines.flow.StateFlow
import java.time.YearMonth

/**
 * "Le mie consegne" (android/SPEC inv. 43): read from the server, reloaded on every live signal (the office's
 * check resets the counter while the screen is open). Offline, the copy loaded earlier in this run is shown.
 */
@Composable
fun DeliveriesRoute(app: AppViewModel, liveSignals: StateFlow<Long>, back: () -> Unit) {
    val current = remember { YearMonth.now(ROME) }
    var month by remember { mutableStateOf(current) }
    var ui by remember { mutableStateOf(DeliveriesUi(current, current, null, offline = false)) }
    val signal by liveSignals.collectAsStateWithLifecycle()
    LaunchedEffect(month, signal) {
        // Another month: nothing of the previous one stays on screen while loading.
        if (ui.month != month) ui = DeliveriesUi(month, current, null, offline = false)
        val loaded = app.deliveries(month.toString())
        ui = when {
            loaded == null -> DeliveriesUi(month, current, null, offline = true)
            loaded.fresh -> DeliveriesUi(month, current, loaded.data, offline = false)
            else -> DeliveriesUi(month, current, loaded.data, offline = true, savedAt = loaded.loadedAt)
        }
    }
    MapScreen(emptyList(), seed = 23, dim = 0.6f) { DeliveriesContent(ui, back, pick = { if (it <= current) month = it }) }
}
