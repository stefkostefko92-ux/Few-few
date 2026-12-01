package eu.carbonstealth.rotta.ui.routes

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.Intents
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.stop.StopActions
import eu.carbonstealth.rotta.ui.stop.StopContent
import kotlinx.coroutines.launch

@Composable
fun StopRoute(graph: AppGraph, app: AppViewModel, stopId: String, back: () -> Unit, complete: (problem: Boolean) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val stops by app.stops.collectAsStateWithLifecycle()
    val parcels by remember(stopId) { graph.trips.parcels(stopId) }.collectAsStateWithLifecycle(emptyList())
    val stop = stops.firstOrNull { it.id == stopId }
    MapScreen(mapStops(stops), seed = stop?.tripId?.hashCode() ?: 7, dim = 0.42f) {
        if (stop == null) return@MapScreen
        StopContent(
            stop,
            position = stops.indexOf(stop) + 1,
            total = stops.size,
            parcels = parcels,
            actions = StopActions(
                back = back,
                navigate = { Intents.navigate(ctx, it) },
                call = { Intents.dial(ctx, it) },
                scanParcels = {
                    scanContinuously(ctx, onCode = { code -> scope.launch { graph.actions.scanParcel(stopId, code); graph.kickSync() } }) {
                        app.say(R.string.act_err_scanner)
                    }
                },
                problem = { complete(true) },
                complete = { complete(false) },
            ),
        )
        MessageOverlay(app)
    }
}

/** Google Play services code scanner (no camera permission): one code after another until the driver cancels. */
private fun scanContinuously(context: Context, onCode: (String) -> Unit, unavailable: () -> Unit) {
    val options = GmsBarcodeScannerOptions.Builder()
        .setBarcodeFormats(Barcode.FORMAT_CODE_128, Barcode.FORMAT_CODE_39, Barcode.FORMAT_EAN_13, Barcode.FORMAT_ITF, Barcode.FORMAT_QR_CODE, Barcode.FORMAT_DATA_MATRIX)
        .build()
    GmsBarcodeScanning.getClient(context, options).startScan()
        .addOnSuccessListener { barcode ->
            barcode.rawValue?.let(onCode)
            scanContinuously(context, onCode, unavailable)
        }
        .addOnFailureListener { unavailable() }
}
