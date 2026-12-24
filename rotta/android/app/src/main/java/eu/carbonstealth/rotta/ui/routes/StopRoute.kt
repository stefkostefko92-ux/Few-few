package eu.carbonstealth.rotta.ui.routes

import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.ui.stop.DelayDialog
import eu.carbonstealth.rotta.ui.stop.DelayChoice
import eu.carbonstealth.rotta.data.DelayReason
import eu.carbonstealth.rotta.data.ActionRepository
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.clearText
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import eu.carbonstealth.rotta.ui.Orders
import eu.carbonstealth.rotta.ui.stop.StopActions
import eu.carbonstealth.rotta.ui.stop.StopContent
import eu.carbonstealth.rotta.ui.stop.StopDetailUi
import kotlinx.coroutines.launch

@Composable
fun StopRoute(graph: AppGraph, app: AppViewModel, stopId: String, back: () -> Unit, complete: (problem: Boolean) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val stops by app.stops.collectAsStateWithLifecycle()
    val parcels by remember(stopId) { graph.trips.parcels(stopId) }.collectAsStateWithLifecycle(emptyList())
    val stop = stops.firstOrNull { it.id == stopId }
    val session by app.session.collectAsStateWithLifecycle()
    val profile by app.profile.collectAsStateWithLifecycle()
    val readReceipts = profile?.readReceipts != null
    // „Letta“ (server inv. 86): opening the detail reads this version — again when the office changes the stop.
    LaunchedEffect(stop?.id, stop?.version, readReceipts) {
        if (stop != null && graph.actions.markRead(stop, readReceipts)) graph.kickSync()
    }
    // One tap closes the return to base: a second one while it is queued is ignored, not reported as an error.
    var arriving by remember(stopId) { mutableStateOf(false) }
    var delayOpen by rememberSaveable { mutableStateOf(false) }
    var delayReason by rememberSaveable { mutableStateOf<DelayReason?>(null) }
    var delayMinutes by rememberSaveable { mutableStateOf<Int?>(null) }
    val delayChoice = DelayChoice(delayReason, delayMinutes)
    val delayNote = rememberTextFieldState()
    // Seen once, then gone: the office took the stop off the trip while it was open.
    var seen by rememberSaveable(stopId) { mutableStateOf(false) }
    LaunchedEffect(stop != null) { if (stop != null) seen = true }
    MapScreen(mapStops(stops), seed = stop?.tripId?.hashCode() ?: 7, dim = 0.42f) {
        if (stop == null) {
            if (seen) StopGone(back)
            return@MapScreen
        }
        StopContent(
            stop,
            route = rememberRoute(app, stop, live = session?.state == TrackSessionEntity.ACTIVE),
            position = stops.indexOf(stop) + 1,
            total = stops.size,
            parcels = parcels,
            detail = remember(stop, stops, readReceipts) { StopDetailUi(readReceipts, Orders.originOf(stop, stops)) },
            actions = StopActions(
                back = back,
                navigate = { Intents.navigate(ctx, it) },
                call = { Intents.dial(ctx, it) },
                scanParcels = {
                    scanContinuously(ctx, onCode = { code ->
                        scope.launch {
                            // A long QR or DataMatrix is over the server's limit (64): say so instead of losing it.
                            if (graph.actions.scanParcel(stopId, code) == ActionRepository.Result.Queued) graph.kickSync()
                            else app.say(R.string.barcode_too_long)
                        }
                    }) {
                        app.say(R.string.act_err_scanner)
                    }
                },
                problem = { complete(true) },
                complete = { complete(false) },
                delay = { delayOpen = true },
                arriveAtBase = arrive@{
                    if (arriving) return@arrive
                    arriving = true
                    scope.launch {
                        when (graph.actions.arriveAtBase(stop)) {
                            // Back to „Fermate“: with nothing left, „Termina viaggio“ is there (inv. 47).
                            ActionRepository.Result.Queued -> {
                                graph.kickSync()
                                back()
                            }
                            ActionRepository.Result.AlreadyClosed -> app.say(R.string.already_closed)
                            // Not a return: this screen offers the button only on one.
                            ActionRepository.Result.Invalid -> arriving = false
                        }
                    }
                },
            ),
        )
        if (delayOpen) {
            DelayDialog(
                choice = delayChoice,
                note = delayNote,
                pick = {
                    delayReason = it.reason
                    delayMinutes = it.minutes
                },
                send = {
                    val reason = delayChoice.reason
                    val minutes = delayChoice.minutes
                    if (reason != null && minutes != null) {
                        scope.launch {
                            when (graph.actions.reportDelay(stopId, reason, minutes, delayNote.text.toString())) {
                                ActionRepository.Result.Queued -> {
                                    graph.kickSync()
                                    app.say(R.string.delay_sent)
                                }
                                // Closed meanwhile: the delay no longer means anything — say it, never pretend it went.
                                ActionRepository.Result.AlreadyClosed -> app.say(R.string.already_closed)
                                // Out of the limits: the dialog stays with what was typed.
                                ActionRepository.Result.Invalid -> {
                                    app.say(R.string.delay_invalid)
                                    return@launch
                                }
                            }
                            delayOpen = false
                            delayReason = null
                            delayMinutes = null
                            delayNote.clearText()
                        }
                    }
                },
                dismiss = { delayOpen = false },
            )
        }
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
