package eu.carbonstealth.rotta.ui.routes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.history.TripHistoryContent
import eu.carbonstealth.rotta.ui.history.TripHistoryUi

/** "I miei viaggi": read from the server each time, not kept on the phone (android/SPEC inv. 40). */
@Composable
fun TripHistoryRoute(app: AppViewModel, back: () -> Unit) {
    var ui by remember { mutableStateOf(TripHistoryUi(null, offline = false)) }
    LaunchedEffect(Unit) {
        ui = when (val r = app.tripHistory()) {
            is ApiResult.Ok -> TripHistoryUi(r.value.trips, offline = false)
            else -> TripHistoryUi(null, offline = true)
        }
    }
    MapScreen(emptyList(), seed = 21, dim = 0.6f) { TripHistoryContent(ui, back) }
}
