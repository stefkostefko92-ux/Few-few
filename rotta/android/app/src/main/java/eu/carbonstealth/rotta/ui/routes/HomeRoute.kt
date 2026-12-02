package eu.carbonstealth.rotta.ui.routes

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
import eu.carbonstealth.rotta.notify.AndroidNotifier
import eu.carbonstealth.rotta.notify.NotificationAsk
import eu.carbonstealth.rotta.tracking.LocationPermission
import eu.carbonstealth.rotta.tracking.TrackingService
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.Intents
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.home.DocumentsContent
import eu.carbonstealth.rotta.ui.home.PrivacyActions
import eu.carbonstealth.rotta.ui.home.PrivacyContent
import eu.carbonstealth.rotta.ui.home.PrivacyUi
import eu.carbonstealth.rotta.ui.home.StopsContent
import eu.carbonstealth.rotta.ui.home.Tab
import eu.carbonstealth.rotta.ui.home.TabBar
import eu.carbonstealth.rotta.ui.home.TodayActions
import eu.carbonstealth.rotta.ui.home.TodayContent
import eu.carbonstealth.rotta.ui.home.TodayUi
import eu.carbonstealth.rotta.ui.theme.MapStop
import kotlinx.coroutines.delay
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
    openDisclosure: (String) -> Unit,
    openChat: () -> Unit = {},
    openChecklist: (tripId: String, thenStart: Boolean) -> Unit = { _, _ -> },
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable { mutableStateOf(Tab.TODAY) }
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
    val theme by app.theme.collectAsStateWithLifecycle()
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
    val checklistPending by app.checklistPending.collectAsStateWithLifecycle()
    val checklistSkipped by app.checklistSkipped.collectAsStateWithLifecycle()
    // The check is done once the server has it, or once it waits in the queue (android/SPEC inv. 38).
    val checkDone: (String) -> Boolean = { id -> trip?.takeIf { it.id == id }?.checklistAt != null || id in checklistPending }
    val startTrip: (String) -> Unit = { tripId ->
        when {
            checklist?.required == true && !checkDone(tripId) -> openChecklist(tripId, true)
            profile?.active != true -> app.say(R.string.tracking_not_authorized)
            LocationPermission.hasFine(ctx) || LocationPermission.hasCoarseOnly(ctx) ->
                app.beginTrip(ctx, tripId) { app.say(R.string.tracking_not_authorized) }
            else -> openDisclosure(tripId)
        }
    }
    val todayActions = TodayActions(
        openStop = openStop,
        navigate = { Intents.navigate(ctx, it) },
        startTrip = startTrip,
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
        endTrip = { app.end(it) },
        openPrivacy = { tab = Tab.PRIVACY },
        openStops = { tab = Tab.STOPS },
        openChat = openChat,
        enableNotifications = {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        },
        notificationsLater = { app.markNotificationsAsked() },
        openChecklist = { trip?.let { openChecklist(it.id, false) } },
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

    MapScreen(mapStops(stops), seed = trip?.id?.hashCode() ?: 7, dim = if (tab == Tab.TODAY) 0f else 0.5f) {
        Box(Modifier.fillMaxSize().padding(bottom = 86.dp)) {
            when (tab) {
                Tab.TODAY -> TodayContent(
                    TodayUi(
                        now, initials, trip, stops, session, serviceAlive, profile?.active == true, pending, online || demo, clockWrong, demo, unread,
                        askNotifications = NotificationAsk.shouldOffer(Build.VERSION.SDK_INT, notificationsOn, notificationsAsked),
                        checklistDue = due,
                        route = nextRoute,
                    ),
                    todayActions,
                )
                Tab.STOPS -> StopsContent(stops, openStop)
                Tab.DOCUMENTS -> DocumentsContent(proofs, stops.associate { it.id to it.name })
                Tab.PRIVACY -> PrivacyContent(
                    PrivacyUi(profile, session, identity?.companyName.orEmpty(), theme, notificationsOn),
                    PrivacyActions(
                        pause = { app.pause(it) },
                        resume = { app.resume(it) },
                        endTrip = { app.end(it) },
                        openHistory = openHistory,
                        pickTheme = { app.setTheme(it) },
                        openNotificationSettings = { Intents.notificationSettings(ctx) },
                        disconnect = {
                            scope.launch {
                                unsent = app.unsentCount()
                                confirmDisconnect = true
                            }
                        },
                    ),
                )
            }
        }
        TabBar(tab, { tab = it }, Modifier.align(Alignment.BottomCenter).padding(horizontal = 16.dp, vertical = 10.dp))
        MessageOverlay(app)
        if (confirmDisconnect) {
            DisconnectDialog(unsent, onConfirm = {
                confirmDisconnect = false
                app.logout { ok -> if (!ok) app.say(R.string.disconnect_offline) }
            }, onDismiss = { confirmDisconnect = false })
        }
    }
}
