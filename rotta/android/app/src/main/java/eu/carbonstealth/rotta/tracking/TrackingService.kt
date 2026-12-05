package eu.carbonstealth.rotta.tracking

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import eu.carbonstealth.rotta.RottaApp
import eu.carbonstealth.rotta.data.TrackSessionEntity
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

/**
 * Foreground service of type `location` for one trip run (android/SPEC inv. 12–19). It is started only by
 * „Inizia viaggio“, never restarts on its own, and follows the run's state in the database: ACTIVE collects,
 * PAUSED collects nothing, ENDED stops the service.
 */
class TrackingService : LifecycleService() {
    private val graph get() = (application as RottaApp).graph
    private lateinit var fused: FusedLocationProviderClient
    private var localId: String? = null
    private var startedElapsed = 0L
    private var updatesOn = false
    private var lastKick = 0L
    private var watch: Job? = null
    private var ticker: Job? = null

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            lifecycleScope.launch { result.locations.forEach { onFix(it) } }
        }
    }

    override fun onCreate() {
        super.onCreate()
        fused = LocationServices.getFusedLocationProviderClient(this)
        TripNotification.createChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        val id = localId
        when (intent?.action) {
            ACTION_START -> begin(intent.getStringExtra(EXTRA_LOCAL_ID))
            ACTION_PAUSE -> if (id != null) lifecycleScope.launch { graph.tracking.pause(id); graph.kickSync() }
            ACTION_RESUME -> if (id != null) lifecycleScope.launch { graph.tracking.resume(id); graph.kickSync() }
            ACTION_END -> if (id != null) lifecycleScope.launch { graph.tracking.end(id) } else shutdown()
            else -> shutdown()
        }
        if (localId == null && intent?.action != ACTION_START) shutdown()
        return START_NOT_STICKY
    }

    private fun begin(id: String?) {
        if (id == null || !LocationPermission.hasFine(this) && !LocationPermission.hasCoarseOnly(this)) {
            shutdown()
            return
        }
        if (localId == id) return
        val notification = TripNotification.build(this, paused = false, stale = false, samplingMinutes = samplingMinutes())
        try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
            ServiceCompat.startForeground(this, TripNotification.ID, notification, type)
        } catch (_: SecurityException) {
            shutdown()
            return
        } catch (_: IllegalStateException) {
            shutdown()
            return
        }
        localId = id
        startedElapsed = SystemClock.elapsedRealtime()
        _running.value = true
        watch?.cancel()
        watch = lifecycleScope.launch { graph.tracking.openSession().collect { reconcile(it) } }
        ticker?.cancel()
        ticker = lifecycleScope.launch {
            while (isActive) {
                delay(60_000)
                checkLimits()
                freshFixIfDue()
                graph.tracking.currentSession()?.let(::refreshNotification)
            }
        }
    }

    private suspend fun reconcile(session: TrackSessionEntity?) {
        if (session == null || session.localId != localId) {
            graph.kickSync()
            shutdown()
            return
        }
        if (session.state == TrackSessionEntity.ACTIVE) startUpdates() else stopUpdates()
        refreshNotification(session)
        checkLimits()
        freshFixIfDue()
    }

    /**
     * As soon as the server has confirmed the run (and then once a minute), ask for one fresh fix if the next one
     * is due: the office sees the truck at once instead of after a whole interval.
     */
    @SuppressLint("MissingPermission") // checked right before
    private suspend fun freshFixIfDue() {
        val id = localId ?: return
        if (!LocationPermission.hasFine(this) && !LocationPermission.hasCoarseOnly(this)) return
        if (!graph.tracking.wantsFix(id)) return
        val request = CurrentLocationRequest.Builder()
            .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
            .setMaxUpdateAgeMillis(0)
            .setDurationMillis(FRESH_FIX_TIMEOUT_MS)
            .build()
        val fix = try {
            fused.getCurrentLocation(request, null).await()
        } catch (_: SecurityException) {
            null
        } catch (_: ApiException) {
            null
        }
        if (fix != null) onFix(fix)
    }

    @SuppressLint("MissingPermission") // checked right before; a revoked permission ends the run (inv. 21a)
    private suspend fun startUpdates() {
        if (updatesOn) return
        if (!LocationPermission.hasFine(this) && !LocationPermission.hasCoarseOnly(this)) {
            localId?.let { graph.tracking.end(it) }
            return
        }
        // Fixes are asked twice as often as they are kept: deliveries drift, and LocationMinimizer.dueAfter keeps
        // exactly one per sampling interval, so the trace keeps the profile's pace instead of halving it.
        val interval = graph.tracking.samplingSeconds * 1000L / 2
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, interval)
            .setMinUpdateIntervalMillis(interval)
            .setMaxUpdateAgeMillis(0)
            .setWaitForAccurateLocation(false)
            .build()
        try {
            fused.requestLocationUpdates(request, callback, Looper.getMainLooper())
            updatesOn = true
        } catch (_: SecurityException) {
            localId?.let { graph.tracking.end(it) }
        }
    }

    private fun stopUpdates() {
        if (!updatesOn) return
        fused.removeLocationUpdates(callback)
        updatesOn = false
    }

    private suspend fun onFix(location: Location) {
        val id = localId ?: return
        if (!LocationPermission.hasFine(this) && !LocationPermission.hasCoarseOnly(this)) {
            graph.tracking.end(id)
            return
        }
        val accuracy = if (location.hasAccuracy()) location.accuracy else null
        val kept = graph.tracking.record(id, location.time, location.latitude, location.longitude, accuracy)
        if (kept && SystemClock.elapsedRealtime() - lastKick > KICK_EVERY_MS) {
            lastKick = SystemClock.elapsedRealtime()
            // Positions are not urgent: they must not spend the expedited quota or demote a waiting expedited round.
            graph.nudgeSync()
        }
        checkLimits()
    }

    /** Counted from the start of the run, on the monotonic and the server-corrected clock ([RunLimit], inv. 19). */
    private suspend fun checkLimits() {
        val id = localId ?: return
        val startedAt = graph.tracking.currentSession()?.takeIf { it.localId == id }?.startedAt
        val over = RunLimit.exceeded(
            elapsedInService = SystemClock.elapsedRealtime() - startedElapsed,
            startedAt = startedAt,
            now = graph.clock.now(),
            maxHours = graph.tracking.maxSessionHours,
        )
        if (over) graph.tracking.end(id)
    }

    private fun refreshNotification(session: TrackSessionEntity) {
        val paused = session.state == TrackSessionEntity.PAUSED
        val interval = graph.tracking.samplingSeconds * 1000L
        val last = session.lastFixAt ?: session.startedAt
        val stale = !paused && graph.clock.now() - last > 2 * interval + STALE_GRACE_MS
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(TripNotification.ID, TripNotification.build(this, paused, stale, samplingMinutes()))
    }

    private fun samplingMinutes(): Int = (graph.tracking.samplingSeconds + 59) / 60

    private fun shutdown() {
        stopUpdates()
        watch?.cancel()
        ticker?.cancel()
        localId = null
        _running.value = false
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        stopUpdates()
        _running.value = false
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "eu.carbonstealth.rotta.trip.START"
        const val ACTION_PAUSE = "eu.carbonstealth.rotta.trip.PAUSE"
        const val ACTION_RESUME = "eu.carbonstealth.rotta.trip.RESUME"
        const val ACTION_END = "eu.carbonstealth.rotta.trip.END"
        const val ACTION_STOP = "eu.carbonstealth.rotta.trip.STOP"
        private const val EXTRA_LOCAL_ID = "localId"
        private const val KICK_EVERY_MS = 120_000L
        private const val STALE_GRACE_MS = 60_000L
        private const val FRESH_FIX_TIMEOUT_MS = 30_000L

        private val _running = MutableStateFlow(false)

        /**
         * Whether the service runs in this process, observed by the Today screen. Set as soon as the driver taps,
         * so the screen never flashes "interrupted"; a killed process leaves a run to resume by hand (inv. 12).
         */
        val running: StateFlow<Boolean> = _running.asStateFlow()

        /**
         * Only from a visible screen, after the driver pressed „Inizia viaggio“ or „Riprendi“ (inv. 12), and only
         * with the location permission: a foreground service of type location may not start without it.
         */
        fun start(context: Context, localId: String) {
            if (!LocationPermission.hasFine(context) && !LocationPermission.hasCoarseOnly(context)) return
            val intent = Intent(context, TrackingService::class.java).setAction(ACTION_START).putExtra(EXTRA_LOCAL_ID, localId)
            _running.value = true
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (_: IllegalStateException) {
                // Not allowed from the background (Android 12+): the run waits for „Riprendi“ on screen.
                _running.value = false
            }
        }

        /** Stops without queueing anything: used when the queue was wiped (revocation, no legal basis). */
        fun stop(context: Context) {
            if (!_running.value) return
            try {
                context.startService(Intent(context, TrackingService::class.java).setAction(ACTION_STOP))
            } catch (_: IllegalStateException) {
                // Not allowed from the background: the process is no longer running the service anyway.
                _running.value = false
            } catch (_: SecurityException) {
                _running.value = false
            }
        }
    }
}
