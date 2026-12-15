package eu.carbonstealth.rotta.ui.routes

import android.app.Activity
import android.content.Context
import android.net.Uri
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.ActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.Money
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.RETURN_KIND
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.complete.CompleteActions
import eu.carbonstealth.rotta.ui.complete.CompleteContent
import eu.carbonstealth.rotta.ui.complete.CompleteViewModel
import eu.carbonstealth.rotta.ui.components.MapScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

@Composable
fun CompleteRoute(graph: AppGraph, app: AppViewModel, stopId: String, problem: Boolean, back: () -> Unit, done: () -> Unit) {
    val ctx = LocalContext.current
    val activity = LocalActivity.current
    val scope = rememberCoroutineScope()
    val stops by app.stops.collectAsStateWithLifecycle()
    val stop = stops.firstOrNull { it.id == stopId }
    val locale = LocalConfiguration.current.locales[0]
    val prefill = stop?.expectedCents?.let { Money.formatAmount(it, locale) }.orEmpty()
    val vm: CompleteViewModel = viewModel(key = "complete-$stopId") { CompleteViewModel(graph, stopId, problem, prefill) }
    val form by vm.form.collectAsStateWithLifecycle()
    val proofs by vm.proofs.collectAsStateWithLifecycle()
    // The path survives the camera rotating or killing the activity, so the photo is never dropped.
    var capturePath by rememberSaveable { mutableStateOf<String?>(null) }
    val strokePx = with(LocalDensity.current) { 3.dp.toPx() }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val file = capturePath?.let(::File) ?: return@rememberLauncherForActivityResult
        if (ok) vm.photoTaken(file) else file.delete()
        capturePath = null
    }
    val scanner = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result: ActivityResult ->
        if (result.resultCode != Activity.RESULT_OK) return@rememberLauncherForActivityResult
        val pages = GmsDocumentScanningResult.fromActivityResultIntent(result.data)?.pages.orEmpty().map { it.imageUri }
        scope.launch { vm.scanned(readAll(ctx, pages)) }
    }

    // Seen once, then gone: the office took the stop off the trip while the form was open.
    var seen by rememberSaveable(stopId) { mutableStateOf(false) }
    LaunchedEffect(stop != null) { if (stop != null) seen = true }
    MapScreen(mapStops(stops), seed = stop?.tripId?.hashCode() ?: 7, dim = 0.55f) {
        if (stop == null) {
            if (seen) StopGone(back)
            return@MapScreen
        }
        // The return to base closes only with „Sono arrivato in sede“ (inv. 47): never through this form.
        if (stop.kind == RETURN_KIND) {
            LaunchedEffect(stop.id) { back() }
            return@MapScreen
        }
        CompleteContent(
            stop,
            form,
            proofs,
            vm.signature,
            vm.cod,
            vm.note,
            CompleteActions(
                back = back,
                pick = vm::pick,
                takePhoto = {
                    val file = vm.newCaptureFile()
                    capturePath = file.absolutePath
                    camera.launch(FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", file))
                },
                scanDocument = {
                    val options = GmsDocumentScannerOptions.Builder()
                        .setGalleryImportAllowed(false)
                        .setPageLimit(MAX_PAGES)
                        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
                        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_BASE)
                        .build()
                    if (activity == null) {
                        app.say(R.string.act_err_scanner)
                    } else {
                        GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
                            .addOnSuccessListener { scanner.launch(IntentSenderRequest.Builder(it).build()) }
                            .addOnFailureListener { app.say(R.string.act_err_scanner) }
                    }
                },
                clearSignature = vm.signature::clear,
                confirm = {
                    vm.confirm(expectsCod = stop.expectedCents != null, strokePx = strokePx) { result ->
                        when (result) {
                            ActionRepository.Result.Queued -> done()
                            ActionRepository.Result.AlreadyClosed -> app.say(R.string.already_closed)
                            ActionRepository.Result.Invalid -> app.say(R.string.cod_invalid)
                        }
                    }
                },
            ),
        )
        MessageOverlay(app)
    }
}

private const val MAX_PAGES = 5

/** Reads the scanner's pages from its own cache and deletes them once read. */
private suspend fun readAll(context: Context, uris: List<Uri>): List<ByteArray> = withContext(Dispatchers.IO) {
    uris.mapNotNull { uri ->
        try {
            context.contentResolver.openInputStream(uri)?.use { it.readBytes() }.also {
                if (uri.scheme == "file") uri.path?.let { p -> File(p).delete() }
            }
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }
}
