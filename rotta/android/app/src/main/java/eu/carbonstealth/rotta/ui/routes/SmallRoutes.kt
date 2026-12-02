package eu.carbonstealth.rotta.ui.routes

import android.Manifest
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.os.LocaleListCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.BuildConfig
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.tracking.LocationPermission
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.Intents
import eu.carbonstealth.rotta.ui.chat.ChatActions
import eu.carbonstealth.rotta.ui.chat.ChatContent
import eu.carbonstealth.rotta.ui.chat.ChatViewModel
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.onboarding.ActivationActions
import eu.carbonstealth.rotta.ui.onboarding.ActivationContent
import eu.carbonstealth.rotta.ui.onboarding.ActivationViewModel
import eu.carbonstealth.rotta.ui.onboarding.AppLanguages
import eu.carbonstealth.rotta.ui.onboarding.DisclosureContent
import eu.carbonstealth.rotta.ui.onboarding.PasswordContent
import eu.carbonstealth.rotta.ui.onboarding.PasswordViewModel
import eu.carbonstealth.rotta.ui.privacy.HistoryContent
import eu.carbonstealth.rotta.ui.privacy.HistoryViewModel
import eu.carbonstealth.rotta.ui.theme.MapStop

/** The app language as one of our five tags. */
fun currentLanguage(fallback: String): String {
    val tag = AppCompatDelegate.getApplicationLocales()[0]?.toLanguageTag() ?: fallback
    return AppLanguages.map { it.first }.firstOrNull { tag == it || tag.startsWith("$it-") || (it == "es-419" && tag.startsWith("es")) } ?: "it"
}

@Composable
fun ActivationRoute(graph: AppGraph) {
    val ctx = LocalContext.current
    val systemTag = LocalConfiguration.current.locales[0].toLanguageTag()
    val vm: ActivationViewModel = viewModel { ActivationViewModel(graph.device, currentLanguage(systemTag)) }
    val ui by vm.ui.collectAsStateWithLifecycle()
    MapScreen(emptyList(), seed = 11, dim = 0.62f) {
        ActivationContent(
            ui,
            vm.fields,
            ActivationActions(
                pickLanguage = { AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(it)) },
                login = vm::login,
                scan = {
                    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                    GmsBarcodeScanning.getClient(ctx, options).startScan()
                        .addOnSuccessListener { code -> code.rawValue?.let(vm::activate) }
                        .addOnFailureListener { vm.scannerMissing() }
                },
                startTyping = vm::startTyping,
                submit = vm::submit,
                cancelTyping = vm::cancelTyping,
                demo = if (BuildConfig.DEMO_AVAILABLE) vm::startDemo else null,
            ),
        )
    }
}

/** The chat with the office (android/SPEC inv. 33). */
@Composable
fun ChatRoute(graph: AppGraph, back: () -> Unit) {
    val vm: ChatViewModel = viewModel { ChatViewModel(graph.chat, graph.state, graph::kickSync) }
    val ui by vm.ui.collectAsStateWithLifecycle()
    // Reading comes first here: the map stays a faint texture behind the bubbles.
    MapScreen(emptyList(), seed = 9, dim = 0.85f) {
        ChatContent(ui, vm.text, ChatActions(back = back, send = vm::send, retry = vm::retry))
    }
}

/** The only screen while the temporary password is in use (android/SPEC inv. 30). */
@Composable
fun PasswordRoute(graph: AppGraph, app: AppViewModel) {
    val vm: PasswordViewModel = viewModel { PasswordViewModel(graph.device) }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val identity by app.identity.collectAsStateWithLifecycle()
    MapScreen(emptyList(), seed = 5, dim = 0.62f) {
        PasswordContent(ui, identity?.driverName.orEmpty(), vm.fields, save = vm::save, logout = { app.logout { } })
    }
}

@Composable
fun HistoryRoute(graph: AppGraph, stops: List<MapStop>, back: () -> Unit) {
    val vm: HistoryViewModel = viewModel { HistoryViewModel(graph.api) }
    val state by vm.state.collectAsStateWithLifecycle()
    MapScreen(stops, seed = 3, dim = 0.6f) { HistoryContent(state, back) }
}

/** Disclosure first, then the system dialog; the trip starts with whatever the driver granted (inv. 14, 21a). */
@Composable
fun DisclosureRoute(app: AppViewModel, tripId: String, back: () -> Unit) {
    val ctx = LocalContext.current
    val profile by app.profile.collectAsStateWithLifecycle()
    val identity by app.identity.collectAsStateWithLifecycle()
    val activity = LocalActivity.current
    var approximate by rememberSaveable { mutableStateOf(false) }
    var blocked by rememberSaveable { mutableStateOf(false) }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        val fine = granted[Manifest.permission.ACCESS_FINE_LOCATION] == true
        val coarse = granted[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        when {
            fine || coarse -> {
                app.beginTrip(ctx, tripId) { app.say(R.string.tracking_not_authorized) }
                if (fine) back() else approximate = true
            }
            // Refused for good: the system no longer asks, only the settings can change it.
            activity != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.ACCESS_FINE_LOCATION) ->
                blocked = true
            else -> {
                app.say(R.string.permission_denied)
                back()
            }
        }
    }
    val p = profile
    MapScreen(emptyList(), seed = 5, dim = 0.5f) {
        if (p == null) return@MapScreen
        DisclosureContent(p, identity?.companyName.orEmpty(), accept = { permissions.launch(LocationPermission.request) }, notNow = back)
        if (approximate) {
            ApproximateDialog(openSettings = {
                Intents.appSettings(ctx)
                back()
            }, onDismiss = back)
        }
        if (blocked) {
            SettingsDialog(R.string.perm_blocked_title, R.string.perm_blocked_text, openSettings = {
                Intents.appSettings(ctx)
                back()
            }, onDismiss = back)
        }
    }
}
