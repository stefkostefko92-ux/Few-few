package eu.carbonstealth.rotta.ui

import eu.carbonstealth.rotta.ui.update.UpdateRequiredContent
import eu.carbonstealth.rotta.update.UpdateState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.onboarding.RevokedContent
import eu.carbonstealth.rotta.ui.routes.ActivationRoute
import eu.carbonstealth.rotta.ui.routes.ChatRoute
import eu.carbonstealth.rotta.ui.routes.CompleteRoute
import eu.carbonstealth.rotta.ui.routes.ChecklistRoute
import eu.carbonstealth.rotta.ui.routes.TripHistoryRoute
import eu.carbonstealth.rotta.ui.routes.DeliveriesRoute
import eu.carbonstealth.rotta.ui.routes.DisclosureRoute
import eu.carbonstealth.rotta.ui.routes.DiscardKeptDialog
import eu.carbonstealth.rotta.ui.routes.HistoryRoute
import eu.carbonstealth.rotta.ui.routes.HomeRoute
import eu.carbonstealth.rotta.ui.routes.PasswordRoute
import eu.carbonstealth.rotta.ui.routes.StopRoute
import eu.carbonstealth.rotta.ui.routes.mapStops
import kotlinx.serialization.Serializable

@Serializable object HomeDest

@Serializable data class StopDest(val stopId: String)

@Serializable data class CompleteDest(val stopId: String, val problem: Boolean)

@Serializable object HistoryDest

@Serializable object TripHistoryDest

@Serializable object DeliveriesDest

@Serializable object ChatDest

@Serializable data class DisclosureDest(val tripId: String)

/** The pre-trip check; [thenStart]: it came from "Inizia viaggio", which continues afterwards (inv. 38). */
@Serializable data class ChecklistDest(val tripId: String, val thenStart: Boolean)

/** Signed in → the day (after the temporary password is changed); revoked → what is kept; otherwise → sign-in. */
@Composable
fun RottaRoot(graph: AppGraph) {
    val context = LocalContext.current.applicationContext
    val app: AppViewModel = viewModel { AppViewModel(graph, context) }
    val identity by app.identity.collectAsStateWithLifecycle()
    val revocation by app.revocation.collectAsStateWithLifecycle()
    val mustChangePassword by app.mustChangePassword.collectAsStateWithLifecycle()
    var reactivating by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(identity) { if (identity != null) reactivating = false }
    when {
        identity != null && mustChangePassword -> PasswordRoute(graph, app)
        identity != null && app.update.collectAsStateWithLifecycle().value is UpdateState.Required -> {
            val required = app.update.collectAsStateWithLifecycle().value as UpdateState.Required
            val busy by app.updating.collectAsStateWithLifecycle()
            val outcome by app.updateOutcome.collectAsStateWithLifecycle()
            val ctx = LocalContext.current
            MapScreen(emptyList(), seed = 31, dim = 0.6f) {
                UpdateRequiredContent(required.release, busy, outcome) { app.installUpdate(ctx) }
            }
        }
        identity != null -> MainNav(graph, app)
        revocation != null && !reactivating -> {
            var unsent by rememberSaveable { mutableIntStateOf(0) }
            var confirmDelete by rememberSaveable { mutableStateOf(false) }
            LaunchedEffect(revocation) { unsent = app.unsentCount() }
            MapScreen(emptyList(), seed = 7, dim = 0.45f) {
                RevokedContent(unsent, reactivate = { reactivating = true }, delete = { confirmDelete = true })
                if (confirmDelete) {
                    DiscardKeptDialog(unsent, onConfirm = {
                        confirmDelete = false
                        app.discardKept()
                    }, onDismiss = { confirmDelete = false })
                }
            }
        }
        else -> ActivationRoute(graph)
    }
}

@Composable
private fun MainNav(graph: AppGraph, app: AppViewModel) {
    val nav = rememberNavController()
    // Every return to the app pulls what the office changed meanwhile, not only the first start.
    LifecycleResumeEffect(Unit) {
        app.refresh()
        onPauseOrDispose { }
    }
    // While the app is on screen the office's changes arrive at once; in the background FCM and the periodic sync
    // take over (android/SPEC inv. 44). The demo has no server to listen to.
    LifecycleStartEffect(Unit) {
        if (!graph.state.demo.value) graph.live.start()
        onStopOrDispose { graph.live.stop() }
    }
    // A tapped notification: open the chat or come back to the day (android/SPEC inv. 34).
    val target by graph.openTarget.collectAsStateWithLifecycle()
    LaunchedEffect(target) {
        when (target) {
            "chat" -> nav.navigate(ChatDest) { launchSingleTop = true }
            "today" -> nav.popBackStack(HomeDest, inclusive = false)
            "end_trip" -> {
                nav.popBackStack(HomeDest, inclusive = false)
                graph.askEndTrip.value = true
            }
        }
        if (target != null) graph.openTarget.value = null
    }
    NavHost(nav, startDestination = HomeDest) {
        composable<HomeDest> {
            HomeRoute(
                app,
                openStop = { nav.navigate(StopDest(it)) },
                openHistory = { nav.navigate(HistoryDest) },
                openTrips = { nav.navigate(TripHistoryDest) },
                openDeliveries = { nav.navigate(DeliveriesDest) },
                openDisclosure = { nav.navigate(DisclosureDest(it)) },
                openChat = { nav.navigate(ChatDest) },
                openChecklist = { tripId, thenStart -> nav.navigate(ChecklistDest(tripId, thenStart)) },
            )
        }
        composable<StopDest> { entry ->
            val dest = entry.toRoute<StopDest>()
            StopRoute(graph, app, dest.stopId, back = { nav.popBackStack() }, complete = { problem -> nav.navigate(CompleteDest(dest.stopId, problem)) })
        }
        composable<CompleteDest> { entry ->
            val dest = entry.toRoute<CompleteDest>()
            CompleteRoute(graph, app, dest.stopId, dest.problem, back = { nav.popBackStack() }, done = { nav.popBackStack(HomeDest, inclusive = false) })
        }
        composable<ChatDest> {
            ChatRoute(graph, back = { nav.popBackStack() })
        }
        composable<TripHistoryDest> {
            TripHistoryRoute(app, back = { nav.popBackStack() })
        }
        composable<DeliveriesDest> {
            DeliveriesRoute(app, graph.liveSignals, back = { nav.popBackStack() })
        }
        composable<HistoryDest> {
            val stops by app.stops.collectAsStateWithLifecycle()
            HistoryRoute(graph, mapStops(stops), back = { nav.popBackStack() })
        }
        composable<ChecklistDest> { entry ->
            val dest = entry.toRoute<ChecklistDest>()
            ChecklistRoute(graph, app, dest.tripId, back = { nav.popBackStack() }, done = {
                if (dest.thenStart) app.startAfterChecklist.value = dest.tripId
                nav.popBackStack()
            })
        }
        composable<DisclosureDest> { entry ->
            val dest = entry.toRoute<DisclosureDest>()
            DisclosureRoute(app, dest.tripId, back = { nav.popBackStack() })
        }
    }
}
