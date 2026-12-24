package eu.carbonstealth.rotta.ui

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.data.TripEntity
import eu.carbonstealth.rotta.tracking.TrackingRepository
import eu.carbonstealth.rotta.tracking.TrackingService
import eu.carbonstealth.rotta.ui.home.CommesseUi
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

/** App-wide state for the home tabs; screens below it get plain values (stateless and screenshot-tested). */
@OptIn(ExperimentalCoroutinesApi::class)
class AppViewModel(private val graph: AppGraph, context: Context) : ViewModel() {
    private val scope = viewModelScope
    private val eager = SharingStarted.WhileSubscribed(5_000)

    val identity = graph.state.identity
    val askEndTrip = graph.askEndTrip
    val revocation = graph.state.revocation
    val mustChangePassword = graph.state.mustChangePassword
    val profile = graph.state.profile
    val clockWrong = graph.state.clockWrong
    val demo = graph.state.demo
    val theme = graph.state.theme

    /** Office messages newer than the last time the chat was open (android/SPEC inv. 33). */
    @OptIn(ExperimentalCoroutinesApi::class)
    val unread = graph.state.chatSeenAt.flatMapLatest { graph.chat.unread(it) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), 0)

    fun setTheme(mode: eu.carbonstealth.rotta.ui.theme.ThemeMode) = graph.state.setTheme(mode)
    val lockEnabled = graph.lock.enabled
    fun setLock(on: Boolean) = graph.lock.setEnabled(on)

    /** The company's pre-trip check and the trips whose check waits in the queue (android/SPEC inv. 38). */
    val checklist = graph.state.checklist
    val brand = graph.state.brand

    /** Where the checked logo with this SHA-256 lives (inv. 42). */
    fun brandLogo(sha: String): java.io.File = graph.brand.logoFile(sha)
    val checklistPending: StateFlow<List<String>> = graph.db.outbox().observeChecklistPending()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    /** An optional check the driver skipped, for this run of the app. */
    val checklistSkipped = kotlinx.coroutines.flow.MutableStateFlow<Set<String>>(emptySet())

    fun skipChecklist(tripId: String) {
        checklistSkipped.value = checklistSkipped.value + tripId
    }

    /** Km and time from here to the stop; null when routing is off or the stop has no address (inv. 39). */
    suspend fun liveRoute(stopId: String, lat: Double, lng: Double) = graph.routes.live(stopId, lat, lng)

    /** Odometer readings waiting in the queue; the skipped ones ("tripId:START") for this run of the app (inv. 40). */
    val odometerPending: StateFlow<List<eu.carbonstealth.rotta.data.OutboxOp>> = graph.db.outbox().observeOdometer()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
    val odometerSkipped = kotlinx.coroutines.flow.MutableStateFlow<Set<String>>(emptySet())

    suspend fun recordOdometer(tripId: String, kind: eu.carbonstealth.rotta.data.OdometerKind, km: Int) =
        graph.actions.recordOdometer(tripId, kind, km).also { if (it == eu.carbonstealth.rotta.data.ActionRepository.Result.Queued) graph.kickSync() }

    /** "I miei viaggi": the last 90 days from the server (inv. 40). */
    suspend fun tripHistory() = graph.api.tripHistory()

    /** A month of "Le mie consegne"; [fresh] false = the server did not answer and this is the earlier copy. */
    data class Deliveries(val data: eu.carbonstealth.rotta.net.DeliveriesResponse, val loadedAt: Long, val fresh: Boolean)

    /** Kept only in memory for this run of the app — nothing about the driver's work is stored on the phone. */
    private val deliveriesSeen = java.util.concurrent.ConcurrentHashMap<String, Deliveries>()

    /** "Le mie consegne" for [month] (YYYY-MM): the server's answer, else the copy from earlier, else null (inv. 43). */
    suspend fun deliveries(month: String): Deliveries? {
        // Per device: after a sign-out another driver on this phone never sees the earlier copy.
        val key = "${graph.state.identity.value?.deviceId}:$month"
        return when (val r = graph.api.deliveries(month)) {
            is eu.carbonstealth.rotta.net.ApiResult.Ok -> Deliveries(r.value, graph.clock.now(), fresh = true).also { deliveriesSeen[key] = it }
            else -> deliveriesSeen[key]?.copy(fresh = false)
        }
    }

    /** „Ore“ shows in the tab bar only when the server said `enabled: true` (android/SPEC inv. 48). */
    val hoursEnabled = graph.state.hoursEnabled

    /** „Informativa“ asked from Opzioni: „Ore“ opens on it. */
    val hoursInfoRequested = kotlinx.coroutines.flow.MutableStateFlow(false)

    fun hoursViewModel() = eu.carbonstealth.rotta.ui.hours.HoursViewModel(graph.hours, graph.absences, graph.state) { graph.kickSync() }


    /** Updates from our server (android/SPEC inv. 41): state, the last attempt, and whether a download runs. */
    val update = graph.updates.state
    val updateOutcome = kotlinx.coroutines.flow.MutableStateFlow<eu.carbonstealth.rotta.update.InstallOutcome?>(null)
    val updating = kotlinx.coroutines.flow.MutableStateFlow(false)
    val updateCheck = kotlinx.coroutines.flow.MutableStateFlow<eu.carbonstealth.rotta.update.UpdateCheck?>(null)

    /** A failed check never reads as "this is the latest version". */
    fun checkUpdates() = scope.launch {
        updateCheck.value = when (graph.updates.check()) {
            null -> eu.carbonstealth.rotta.update.UpdateCheck.Failed
            eu.carbonstealth.rotta.update.UpdateState.None -> eu.carbonstealth.rotta.update.UpdateCheck.UpToDate
            else -> eu.carbonstealth.rotta.update.UpdateCheck.Newer
        }
    }

    fun installUpdate(context: android.content.Context) = scope.launch {
        if (updating.value) return@launch
        updating.value = true
        val outcome = graph.updates.install()
        updating.value = false
        updateOutcome.value = outcome
        if (outcome == eu.carbonstealth.rotta.update.InstallOutcome.NeedsPermission) {
            context.startActivity(graph.installer.permissionIntent())
        }
    }

    /** "Inizia viaggio" went through the check first: Home continues the start for this trip. */
    val startAfterChecklist = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)

    val notificationsAsked = graph.state.notificationsAsked

    fun markNotificationsAsked() = graph.state.markNotificationsAsked()

    val trip: StateFlow<TripEntity?> = combine(graph.trips.trips(), graph.tracking.openSession()) { trips, session ->
        pickTrip(trips, session?.tripId)
    }.stateIn(scope, eager, null)

    val stops: StateFlow<List<StopView>> = trip
        .flatMapLatest { t -> if (t == null) flowOf(emptyList()) else graph.trips.stops(t.id) }
        .stateIn(scope, eager, emptyList())

    val session: StateFlow<TrackSessionEntity?> = graph.tracking.openSession().stateIn(scope, eager, null)

    /** Today, checked every minute: at midnight „Oggi“ moves on without a restart. */
    private val today = flow {
        while (true) {
            emit(LocalDate.now())
            delay(TODAY_TICK_MS)
        }
    }.distinctUntilChanged()

    /** „Commesse“: today's and the next days' trips with their orders (android/SPEC inv. 46). */
    val upcoming: StateFlow<CommesseUi> = combine(graph.trips.trips(), graph.trips.allStops(), today) { trips, all, day ->
        CommesseUi(Orders.upcoming(trips, all, day.toString()), day)
    }.stateIn(scope, eager, CommesseUi(emptyList(), LocalDate.now()))

    val pending: StateFlow<Int> = graph.db.outbox().observePendingCount().stateIn(scope, eager, 0)

    /**
     * „Hai iniziato il turno?“ on „Fermate“: a trip is under way, and today has no punch, queued or on the server,
     * and no shift left open (inv. 48). A reminder only — nothing stops.
     */
    val shiftReminder: StateFlow<Boolean> = combine(
        graph.state.hoursEnabled,
        today.flatMapLatest { graph.hours.observe(graph.hours.currentMonth()) },
        graph.hours.observePending(),
        trip,
    ) { on, snapshot, pending, t ->
        on && snapshot?.punches == true && eu.carbonstealth.rotta.core.ShiftRules.reminderDue(
            tripUnderWay = t?.status == "IN_PROGRESS",
            // The copy may be from before midnight in Rome: only today's punches count.
            todayPunches = snapshot.today.count { eu.carbonstealth.rotta.core.HoursMonths.sameDay(it.at, graph.clock.now()) },
            lastServerKind = snapshot.lastPunch?.kind,
            pendingKinds = pending.filter { it.type == eu.carbonstealth.rotta.data.SHIFT_PUNCH }.mapNotNull { it.outcomeCode },
        )
    }.stateIn(scope, eager, false)

    val proofsToday = graph.proofs.since(startOfToday()).stateIn(scope, eager, emptyList())

    val online: StateFlow<Boolean> = callbackFlow {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                trySend(true)
            }

            override fun onLost(network: Network) {
                trySend(false)
            }
        }
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        trySend(caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true)
        cm.registerDefaultNetworkCallback(cb)
        awaitClose { cm.unregisterNetworkCallback(cb) }
    }.stateIn(scope, eager, true)

    private val _message = MutableStateFlow<Int?>(null)
    val message: StateFlow<Int?> = _message.asStateFlow()

    fun say(res: Int?) {
        _message.value = res
    }

    fun refresh() {
        scope.launch {
            graph.sync.run()
            graph.device.purgeExpiredKept(graph.clock.now())
        }
    }

    /** After the disclosure and the permission: queue START and start the service from this visible screen. */
    fun beginTrip(context: Context, tripId: String, onNotAuthorized: () -> Unit) {
        scope.launch {
            when (val r = graph.tracking.begin(tripId)) {
                is TrackingRepository.Begin.Started -> {
                    TrackingService.start(context, r.localId)
                    graph.kickSync()
                }
                TrackingRepository.Begin.NotAuthorized -> onNotAuthorized()
            }
        }
    }

    /** A run the system killed: only the driver's tap brings it back (android/SPEC inv. 12). */
    fun resumeService(context: Context, localId: String) = TrackingService.start(context, localId)

    fun pause(localId: String) = scope.launch {
        graph.tracking.pause(localId)
        graph.kickSync()
    }

    fun resume(localId: String) = scope.launch {
        graph.tracking.resume(localId)
        graph.kickSync()
    }

    fun end(localId: String) = scope.launch {
        graph.tracking.end(localId)
        graph.kickSync()
    }

    suspend fun unsentCount(): Int = graph.device.unsentCount()

    fun logout(onDone: (Boolean) -> Unit) = scope.launch { onDone(graph.device.logout()) }

    fun discardKept() = scope.launch { graph.device.discardKept() }

    fun dismissConflict(stopId: String) = scope.launch { graph.db.trips().clearConflict(stopId) }

    companion object {
        private const val TODAY_TICK_MS = 60_000L

        /**
         * The trip of the open run, else the one under way, else today's (even when just completed, so „Fine
         * viaggio“ stays in reach), else the next planned one.
         */
        fun pickTrip(trips: List<TripEntity>, runTripId: String? = null): TripEntity? {
            val today = LocalDate.now().toString()
            return trips.firstOrNull { it.id == runTripId }
                ?: trips.firstOrNull { it.status == "IN_PROGRESS" }
                ?: trips.firstOrNull { it.date == today && it.status == "PLANNED" }
                ?: trips.lastOrNull { it.date == today }
                ?: trips.filter { it.status == "PLANNED" && it.date >= today }.minByOrNull { it.date }
        }

        fun startOfToday(): Long = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    }
}
