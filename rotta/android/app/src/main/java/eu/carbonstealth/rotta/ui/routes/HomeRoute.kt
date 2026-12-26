package eu.carbonstealth.rotta.ui.routes

import eu.carbonstealth.rotta.update.UpdateState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import eu.carbonstealth.rotta.ui.odometer.OdometerDialog
import eu.carbonstealth.rotta.data.TripEntity
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.data.TrackSessionEntity
import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.home.rememberBrand
import eu.carbonstealth.rotta.notify.AndroidNotifier
import eu.carbonstealth.rotta.notify.NotificationAsk
import eu.carbonstealth.rotta.tracking.LocationPermission
import eu.carbonstealth.rotta.tracking.TrackingService
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.home.CommesseContent
import eu.carbonstealth.rotta.ui.home.DocumentsContent
import eu.carbonstealth.rotta.ui.home.EndTripDialog
import eu.carbonstealth.rotta.ui.home.StopsHomeContent
import eu.carbonstealth.rotta.ui.home.Tab
import eu.carbonstealth.rotta.ui.home.TabBar
import eu.carbonstealth.rotta.ui.home.TodayActions
import eu.carbonstealth.rotta.ui.home.TodayUi
import eu.carbonstealth.rotta.ui.theme.MapStop
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.launch

fun mapStops(stops: List<StopView>): List<MapStop> {
    val next = stops.firstOrNull { it.effectiveStatus == "PENDING" }?.id
    return stops.map { MapStop(it.lat, it.lng, done = it.effectiveStatus != "PENDING", next = it.id == next) }
}

@Composable
fun HomeRoute(
    app: AppViewModel,
    openStop: (String) -> Unit,
    openHistory: () -> Unit,
    openTrips: () -> Unit = {},
    openDeliveries: () -> Unit = {},
    openDisclosure: (String) -> Unit,
    openChat: () -> Unit = {},
    openChecklist: (tripId: String, thenStart: Boolean) -> Unit = { _, _ -> },
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable { mutableStateOf(Tab.START) }
    var confirmDisconnect by rememberSaveable { mutableStateOf(false) }
    var unsent by remember { mutableIntStateOf(0) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    val identity by app.identity.collectAsStateWithLifecycle()
    val profile by app.profile.collectAsStateWithLifecycle()
    val trip by app.trip.collectAsStateWithLifecycle()
    val stops by app.stops.collectAsStateWithLifecycle()
    val session by app.session.collectAsStateWithLifecycle()
    val pending by app.pending.collectAsStateWithLifecycle()
    val online by app.online.collectAsStateWithLifecycle()
    val clockWrong by app.clockWrong.collectAsStateWithLifecycle()
    val proofs by app.proofsToday.collectAsStateWithLifecycle()
    val serviceAlive by TrackingService.running.collectAsStateWithLifecycle()
    val demo by app.demo.collectAsStateWithLifecycle()
    val unread by app.unread.collectAsStateWithLifecycle()
    val upcoming by app.upcoming.collectAsStateWithLifecycle()
    val hoursOn by app.hoursEnabled.collectAsStateWithLifecycle()
    val shiftReminder by app.shiftReminder.collectAsStateWithLifecycle()
    // The section went away (the company turned it off, an older server): do not stay on an empty tab.
    LaunchedEffect(hoursOn, tab) { if (!hoursOn && tab == Tab.HOURS) tab = Tab.START }
    val notificationsAsked by app.notificationsAsked.collectAsStateWithLifecycle()
    // Read again on every return: the driver may have changed it in the phone's settings.
    var notificationsOn by remember { mutableStateOf(AndroidNotifier.granted(ctx)) }
    LifecycleResumeEffect(Unit) {
        notificationsOn = AndroidNotifier.granted(ctx)
        onPauseOrDispose { }
    }
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        notificationsOn = ok
        app.markNotificationsAsked()
    }

    val checklist by app.checklist.collectAsStateWithLifecycle()
    val brand = rememberBrand(app.brand.collectAsStateWithLifecycle().value, app::brandLogo)
    val checklistPending by app.checklistPending.collectAsStateWithLifecycle()
    val checklistSkipped by app.checklistSkipped.collectAsStateWithLifecycle()
    // The check is done once the server has it, or once it waits in the queue (android/SPEC inv. 38).
    val checkDone: (String) -> Boolean = { id -> trip?.takeIf { it.id == id }?.checklistAt != null || id in checklistPending }
    // The odometer at the start and at the end (android/SPEC inv. 40): asked once, "Non ora" skips it.
    val update by app.update.collectAsStateWithLifecycle()
    val updating by app.updating.collectAsStateWithLifecycle()
    val updateOutcome by app.updateOutcome.collectAsStateWithLifecycle()
    val odoPending by app.odometerPending.collectAsStateWithLifecycle()
    val odoSkipped by app.odometerSkipped.collectAsStateWithLifecycle()
    val reading: (OdometerKind) -> Int? = { kind ->
        trip?.let { t ->
            (if (kind == OdometerKind.START) t.odometerStartKm else t.odometerEndKm)
                ?: odoPending.firstOrNull { it.tripId == t.id && it.outcomeCode == kind.name }?.km
        }
    }
    val needsOdo: (OdometerKind) -> Boolean = { kind ->
        trip != null && reading(kind) == null && "${trip?.id}:$kind" !in odoSkipped
    }
    var odoAsk by remember { mutableStateOf<Pair<OdometerKind, () -> Unit>?>(null) }
    val odoField = rememberTextFieldState()
    var odoInvalid by remember { mutableStateOf(false) }
    fun startTrip(tripId: String) {
        when {
            checklist?.required == true && !checkDone(tripId) -> openChecklist(tripId, true)
            needsOdo(OdometerKind.START) -> odoAsk = OdometerKind.START to { startTrip(tripId) }
            profile?.active != true -> app.say(R.string.tracking_not_authorized)
            LocationPermission.hasFine(ctx) || LocationPermission.hasCoarseOnly(ctx) ->
                app.beginTrip(ctx, tripId) { app.say(R.string.tracking_not_authorized) }
            else -> openDisclosure(tripId)
        }
    }
    // Ending is not undone from the phone: every „Fine viaggio“ (screen, options, notification) asks first.
    var endAsk by rememberSaveable { mutableStateOf<String?>(null) }
    val endTrip: (String) -> Unit = { localId -> endAsk = localId }
    val askEnd by app.askEndTrip.collectAsStateWithLifecycle()
    LaunchedEffect(askEnd) {
        if (!askEnd) return@LaunchedEffect
        app.askEndTrip.value = false
        // After a cold start the run is read from the database a moment later; nothing running, nothing to ask.
        withTimeoutOrNull(3_000) { app.session.first { it != null } }?.let { endAsk = it.localId }
    }
    val todayActions = TodayActions(
        openStop = openStop,
        startTrip = { startTrip(it) },
        pause = { app.pause(it) },
        resume = { app.resume(it) },
        restartService = { localId ->
            // Without the permission a location service may not start: ask again through the disclosure.
            if (LocationPermission.hasFine(ctx) || LocationPermission.hasCoarseOnly(ctx)) {
                app.resumeService(ctx, localId)
            } else {
                trip?.let { openDisclosure(it.id) }
            }
        },
        endTrip = endTrip,
        openOptions = { tab = Tab.OPTIONS },
        openHours = { tab = Tab.HOURS },
        openChat = openChat,
        enableNotifications = {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        },
        notificationsLater = { app.markNotificationsAsked() },
        openChecklist = { trip?.let { openChecklist(it.id, false) } },
        openOdometer = { odometerDue(trip, stops, needsOdo)?.let { odoAsk = it to {} } },
        installUpdate = { app.installUpdate(ctx) },
    )
    // Back from the check that "Inizia viaggio" asked for: the start goes on.
    val startAfter by app.startAfterChecklist.collectAsStateWithLifecycle()
    LaunchedEffect(startAfter, checklistPending) {
        val id = startAfter ?: return@LaunchedEffect
        if (checkDone(id)) {
            app.startAfterChecklist.value = null
            startTrip(id)
        }
    }
    val due = trip?.let { t ->
        val open = t.status == "PLANNED" || t.status == "IN_PROGRESS"
        checklist?.items?.size?.takeIf { open && !checkDone(t.id) && t.id !in checklistSkipped }
    } ?: 0
    val nextStop = stops.firstOrNull { it.effectiveStatus == "PENDING" }
    val nextRoute = rememberRoute(app, nextStop, live = session?.state == TrackSessionEntity.ACTIVE)
    val name = identity?.driverName.orEmpty()
    val initials = name.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }

    MapScreen(mapStops(stops), seed = trip?.id?.hashCode() ?: 7, dim = if (tab == Tab.STOPS) 0f else 0.5f) {
        Box(Modifier.fillMaxSize().padding(bottom = 86.dp)) {
            when (tab) {
                Tab.STOPS -> StopsHomeContent(
                    TodayUi(
                        now, initials, trip, stops, session, serviceAlive, profile?.active == true, pending, online || demo, clockWrong, demo, unread,
                        askNotifications = NotificationAsk.shouldOffer(Build.VERSION.SDK_INT, notificationsOn, notificationsAsked),
                        checklistDue = due,
                        odometerDue = odometerDue(trip, stops, needsOdo),
                        update = (update as? UpdateState.Available)?.release,
                        updating = updating,
                        updateOutcome = updateOutcome,
                        route = nextRoute,
                        brand = brand,
                        shiftReminder = shiftReminder,
                    ),
                    todayActions,
                )
                Tab.COMMESSE -> CommesseContent(upcoming, openTrips, openDeliveries)
                Tab.HOURS -> eu.carbonstealth.rotta.ui.hours.HoursRoute(app)
                Tab.DOCUMENTS -> DocumentsContent(proofs, stops.associate { it.id to it.name }, openChat = openChat)
                Tab.OPTIONS -> OptionsRoute(app, profile, session, identity?.companyName.orEmpty(), notificationsOn, endTrip, openHistory, openHoursInfo = {
                    app.hoursInfoRequested.value = true
                    tab = Tab.HOURS
                }) {
                    scope.launch {
                        unsent = app.unsentCount()
                        confirmDisconnect = true
                    }
                }
            }
        }
        TabBar(tab, { tab = it }, Modifier.align(Alignment.BottomCenter).padding(horizontal = 16.dp, vertical = 10.dp), hours = hoursOn)
        MessageOverlay(app)
        endAsk?.let { localId ->
            EndTripDialog(
                onConfirm = {
                    endAsk = null
                    if (needsOdo(OdometerKind.END)) odoAsk = OdometerKind.END to { app.end(localId) } else app.end(localId)
                },
                onDismiss = { endAsk = null },
            )
        }
        odoAsk?.let { (kind, then) ->
            val t = trip
            OdometerDialog(
                kind,
                odoField,
                odoInvalid,
                save = {
                    val km = odoField.text.toString().toIntOrNull()
                    if (t != null && km != null) {
                        scope.launch {
                            when (val r = app.recordOdometer(t.id, kind, km)) {
                                ActionRepository.Result.Invalid -> odoInvalid = true
                                else -> {
                                    // Already recorded: the new figure was not kept, so do not say "saved".
                                    app.say(if (r == ActionRepository.Result.Queued) R.string.odo_saved else R.string.odo_already)
                                    odoAsk = null
                                    odoInvalid = false
                                    odoField.clearText()
                                    then()
                                }
                            }
                        }
                    }
                },
                skip = {
                    t?.let { app.odometerSkipped.value = app.odometerSkipped.value + "${it.id}:$kind" }
                    odoAsk = null
                    odoInvalid = false
                    odoField.clearText()
                    then()
                },
            )
        }
        if (confirmDisconnect) {
            DisconnectDialog(unsent, onConfirm = {
                confirmDisconnect = false
                app.logout { ok -> if (!ok) app.say(R.string.disconnect_offline) }
            }, onDismiss = { confirmDisconnect = false })
        }
    }
}

/** START while the trip is ahead or on the road; END once it is over (all stops closed). Null when nothing is due. */
private fun odometerDue(trip: TripEntity?, stops: List<StopView>, needs: (OdometerKind) -> Boolean): OdometerKind? {
    val t = trip ?: return null
    if (t.status == "CANCELLED") return null
    val over = t.status == "COMPLETED" || (stops.isNotEmpty() && stops.none { it.effectiveStatus == "PENDING" })
    return when {
        !over && needs(OdometerKind.START) -> OdometerKind.START
        over && needs(OdometerKind.END) -> OdometerKind.END
        else -> null
    }
}
