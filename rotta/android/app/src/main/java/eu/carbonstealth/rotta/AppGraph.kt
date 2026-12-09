package eu.carbonstealth.rotta

import eu.carbonstealth.rotta.security.AppLock
import android.content.Context
import android.os.Build
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.BrandRepository
import eu.carbonstealth.rotta.data.ChatRepository
import eu.carbonstealth.rotta.data.DeviceSession
import eu.carbonstealth.rotta.data.AbsenceRepository
import eu.carbonstealth.rotta.data.HoursRepository
import eu.carbonstealth.rotta.data.ProofRepository
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.TripRepository
import eu.carbonstealth.rotta.demo.DemoBackend
import eu.carbonstealth.rotta.net.AuthSession
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.HttpCore
import eu.carbonstealth.rotta.notify.AndroidNotifier
import eu.carbonstealth.rotta.push.PushChannel
import eu.carbonstealth.rotta.route.RouteRepository
import eu.carbonstealth.rotta.update.AndroidInstaller
import eu.carbonstealth.rotta.update.AndroidApkCheck
import eu.carbonstealth.rotta.update.UpdateManager
import eu.carbonstealth.rotta.push.PushChannels
import eu.carbonstealth.rotta.security.KeystoreCipher
import eu.carbonstealth.rotta.security.KeystoreVault
import eu.carbonstealth.rotta.sync.LiveChannel
import eu.carbonstealth.rotta.sync.RoundTrigger
import eu.carbonstealth.rotta.sync.SyncEngine
import eu.carbonstealth.rotta.sync.SyncScheduler
import eu.carbonstealth.rotta.tracking.TrackingRepository
import eu.carbonstealth.rotta.tracking.TrackingService
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import okhttp3.HttpUrl.Companion.toHttpUrl
import java.io.File

/** Manual dependency graph: one instance per process, shared by UI, WorkManager and the trip service. */
class AppGraph(private val context: Context) {
    val clock = ServerClock()
    val state = AppState(context)
    val db: RottaDatabase = RottaDatabase.open(context)
    val demo = DemoBackend(File(context.filesDir, "demo.json"), enabled = { BuildConfig.DEMO_AVAILABLE && state.demo.value })
    val api = DriverApi(HttpCore(BuildConfig.API_BASE_URL.toHttpUrl(), HttpCore.client(listOf(demo)), clock)).also {
        it.onPasswordChangeRequired = { state.setMustChangePassword(true) }
    }
    val auth = AuthSession(
        vault = KeystoreVault(context, KeystoreCipher()),
        onRevoked = { device.onRevoked(clock.now()) },
        refresher = { api.refreshTokens(it) },
    ).also { api.auth = it }
    val trips = TripRepository(db, api)
    val actions = ActionRepository(db, clock)
    val proofs = ProofRepository(context, db, clock)
    val tracking = TrackingRepository(db, api, state, clock)
    /** Firebase starts only with the server's details after sign-in (android/SPEC inv. 35). */
    val push: PushChannel = PushChannels.create(context) { state.pushConfig }
    val brand = BrandRepository(api, File(context.filesDir, "brand"), state)
    val hours = HoursRepository(db, api, state, clock, File(context.cacheDir, "hours"))
    val absences = AbsenceRepository(db, hours)
    val device: DeviceSession = DeviceSession(
        db, api, auth, state, proofs, tracking, { TrackingService.stop(context) }, demo::reset, forgetPush = { push.forget() },
        forgetBrand = brand::wipe, forgetHours = hours::wipeFiles,
    )
    val chat = ChatRepository(db, api, clock, state)
    val routes = RouteRepository(api)
    val installer = AndroidInstaller(context)
    /** The optional app lock (android/SPEC inv. 51): off by default. */
    val lock = AppLock(context)
    val updates = UpdateManager(
        api, File(context.cacheDir, "updates"), BuildConfig.VERSION_CODE, AndroidApkCheck(context), installer,
        enabled = BuildConfig.SELF_UPDATE,
    )
    val notifier = AndroidNotifier(context)
    val sync = SyncEngine(db, api, trips, proofs, tracking, state, clock, chat, push, brand, hours, notifier)

    /**
     * After a driver's action: expedited on Android 12+, where it needs no notice; on 8–11 expedited work would show
     * one for every tap, so it stays normal there (android/SPEC inv. 35).
     */
    fun kickSync() = SyncScheduler.kick(context, expedited = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)

    /** Background work that is not urgent: never replaces a waiting or running round, never spends the quota. */
    fun nudgeSync() = SyncScheduler.nudge(context)

    /**
     * The live channel and its rounds. Last line of defence: a coroutine here that throws must not close the driver's
     * app — the next signal, the periodic sync or the next return to the app does the work again.
     */
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default + CoroutineExceptionHandler { _, _ -> })

    /** A live signal runs the round at once; on "try later" or an error WorkManager takes over (android/SPEC inv. 44). */
    private val liveRound = RoundTrigger(appScope, round = { sync.run() }) { result ->
        when (result) {
            SyncEngine.Result.Done -> Unit
            SyncEngine.Result.TrackingRevoked -> onTrackingRevoked()
            // The app is in front and the round just failed: WorkManager's backoff, not another expedited run.
            SyncEngine.Result.RetryLater, null -> nudgeSync()
        }
    }

    /** Counts the live signals: screens read straight from the server ("Le mie consegne") reload on each one. */
    val liveSignals = MutableStateFlow(0L)

    /** The office's changes while the app is in front, without Firebase (android/SPEC inv. 44). */
    val live = LiveChannel(
        open = { api.openEvents() },
        onSignal = {
            liveSignals.update { it + 1 }
            liveRound.fire()
        },
        scope = appScope,
    )

    /** Where a tapped notification wants to go ("chat" or "today"); the navigation consumes it. */
    val openTarget = MutableStateFlow<String?>(null)

    /** The trip notification asked to end the run: the Today screen shows its confirmation once. */
    val askEndTrip = MutableStateFlow(false)

    /** The company switched tracking off: the service stops and the driver is told (inv. 18). */
    fun onTrackingRevoked() = TrackingService.stop(context)
}
