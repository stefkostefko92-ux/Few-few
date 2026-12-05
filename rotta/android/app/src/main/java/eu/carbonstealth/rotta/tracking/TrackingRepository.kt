package eu.carbonstealth.rotta.tracking

import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.TrackEntity
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.SampleDto
import eu.carbonstealth.rotta.tracking.UplinkPlanner.Step
import eu.carbonstealth.rotta.tracking.UplinkPolicy.Effect
import eu.carbonstealth.rotta.tracking.UplinkPolicy.Outcome
import kotlinx.coroutines.flow.Flow
import java.util.UUID
import kotlin.math.max

/** The trip run on the phone and its ordered uplink (android/SPEC inv. 11–19). */
class TrackingRepository(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val state: AppState,
    private val clock: ServerClock,
) {
    sealed interface Begin {
        data class Started(val localId: String) : Begin
        /** The company has no legal basis on file: the trip runs without position (inv. 11). */
        data object NotAuthorized : Begin
    }

    enum class Uplink { Done, RetryLater, NotAuthorized }

    fun openSession(): Flow<TrackSessionEntity?> = db.track().observeOpenSession()

    suspend fun currentSession(): TrackSessionEntity? = db.track().openSession()

    /**
     * The server's start of the run (inv. 19): null until the server has confirmed the START. Before that the start
     * is the phone's own clock, which may be hours off the corrected time and would end a run that just began.
     */
    suspend fun serverStartedAt(localId: String): Long? =
        db.track().session(localId)?.takeIf { it.serverId != null }?.startedAt

    val samplingSeconds: Int get() = LocationMinimizer.clampSampling(state.profile.value?.samplingSeconds ?: 300)

    val maxSessionHours: Int get() = state.profile.value?.maxSessionHours ?: DEFAULT_MAX_HOURS

    suspend fun begin(tripId: String): Begin = db.withTransaction {
        if (state.profile.value?.active != true) return@withTransaction Begin.NotAuthorized
        val open = db.track().openSession()
        if (open != null && open.tripId == tripId) return@withTransaction Begin.Started(open.localId)
        if (open != null) enqueue(open.localId, QueueKind.STOP).also { db.track().setState(open.localId, TrackSessionEntity.ENDED) }
        val localId = UUID.randomUUID().toString()
        val now = clock.now()
        db.track().upsertSession(TrackSessionEntity(localId, tripId, serverId = null, startedAt = now, state = TrackSessionEntity.ACTIVE))
        db.track().insert(TrackEntity(localSession = localId, kind = QueueKind.START.name, tripId = tripId, recordedAt = now, lat = null, lng = null, accuracyM = null))
        Begin.Started(localId)
    }

    suspend fun pause(localId: String) = transition(localId, QueueKind.BREAK, TrackSessionEntity.PAUSED)

    suspend fun resume(localId: String) = transition(localId, QueueKind.RESUME, TrackSessionEntity.ACTIVE)

    suspend fun end(localId: String) = transition(localId, QueueKind.STOP, TrackSessionEntity.ENDED)

    /**
     * Keeps a fix only while the run is active, only at the profile's pace (inv. 15–16, 19), and only once the server
     * has confirmed the START or RESUME before it: the server times sessions and breaks on arrival, so an earlier fix
     * would be refused (OUT_OF_WINDOW / ON_BREAK) and would still have used up the interval.
     */
    suspend fun record(localId: String, phoneTime: Long, lat: Double, lng: Double, accuracyM: Float?): Boolean =
        db.withTransaction {
            val session = db.track().session(localId) ?: return@withTransaction false
            if (session.state != TrackSessionEntity.ACTIVE) return@withTransaction false
            if (db.track().unconfirmed(localId) > 0) return@withTransaction false
            val corrected = clock.correct(phoneTime)
            val floor = session.notBefore
            if (floor != null && corrected < floor - CLOCK_ERROR_MS) return@withTransaction false
            val at = if (floor != null) max(corrected, floor + 1) else corrected
            if (!LocationMinimizer.dueAfter(session.lastFixAt, at, samplingSeconds)) return@withTransaction false
            val s = LocationMinimizer.minimize(at, lat, lng, accuracyM)
            db.track().insert(
                TrackEntity(localSession = localId, kind = QueueKind.POSITION.name, tripId = null, recordedAt = s.recordedAt, lat = s.lat, lng = s.lng, accuracyM = s.accuracyM),
            )
            db.track().setLastFix(localId, at)
            val over = db.track().positionCount() - MAX_PENDING
            if (over > 0) db.track().dropOldestPositions(over)
            true
        }

    /** Sends the queue in order until it is empty or the network asks to stop. */
    suspend fun uplink(): Uplink {
        while (true) {
            val head = db.track().head(UplinkPlanner.MAX_BATCH + 1).map(::toItem)
            val ids = db.track().serverIds().associate { it.localId to it.serverId }
            val step = UplinkPlanner.next(head, ids, clock.now()) ?: break
            if (step is Step.Drop) {
                db.track().delete(step.items.map { it.seq })
                continue
            }
            val outcome = send(step)
            when (UplinkPolicy.decide(outcome)) {
                Effect.DeleteStep -> db.track().delete(itemsOf(step).map { it.seq })
                Effect.DeleteSession -> dropSession(itemsOf(step).first().localSession)
                Effect.WipeAndStop -> {
                    db.withTransaction {
                        db.track().clear()
                        db.track().endAll()
                    }
                    return Uplink.NotAuthorized
                }
                Effect.RetryLater -> return Uplink.RetryLater
            }
        }
        db.track().purgeEnded()
        return Uplink.Done
    }

    suspend fun wipe() = db.track().wipe()

    /** True when a fresh fix would be kept now: the run is active, confirmed, and the interval has passed. */
    suspend fun wantsFix(localId: String): Boolean {
        val session = db.track().session(localId) ?: return false
        if (session.state != TrackSessionEntity.ACTIVE || db.track().unconfirmed(localId) > 0) return false
        return LocationMinimizer.dueAfter(session.lastFixAt, clock.now(), samplingSeconds)
    }

    private suspend fun send(step: Step): Outcome = when (step) {
        is Step.Start -> {
            val r = api.startTracking(step.item.tripId.orEmpty())
            if (r is ApiResult.Ok) db.track().setServerId(step.item.localSession, r.value.sessionId, Times.parse(r.value.startedAt))
            outcomeOf(r)
        }
        is Step.Positions -> outcomeOf(
            api.positions(
                step.sessionId,
                step.items.map { SampleDto(Times.format(it.recordedAt), it.lat ?: 0.0, it.lng ?: 0.0, it.accuracyM) },
            ),
        )
        is Step.Command -> {
            val r = api.trackingCommand(commandPath(step.item.kind), step.sessionId)
            val at = (r as? ApiResult.Ok)?.value?.at?.let(Times::parse)
            if (step.item.kind == QueueKind.RESUME && at != null) db.track().setNotBefore(step.item.localSession, at)
            outcomeOf(r)
        }
        is Step.Drop -> Outcome.Ok
    }

    private suspend fun dropSession(localSession: String) = db.withTransaction {
        db.track().deleteSession(localSession)
        db.track().setState(localSession, TrackSessionEntity.ENDED)
    }

    private suspend fun transition(localId: String, kind: QueueKind, newState: String) = db.withTransaction {
        val session = db.track().session(localId) ?: return@withTransaction
        if (session.state == TrackSessionEntity.ENDED) return@withTransaction
        enqueue(localId, kind)
        db.track().setState(localId, newState)
    }

    private suspend fun enqueue(localId: String, kind: QueueKind) {
        db.track().insert(TrackEntity(localSession = localId, kind = kind.name, tripId = null, recordedAt = clock.now(), lat = null, lng = null, accuracyM = null))
    }

    private fun itemsOf(step: Step): List<QueueItem> = when (step) {
        is Step.Start -> listOf(step.item)
        is Step.Positions -> step.items
        is Step.Command -> listOf(step.item)
        is Step.Drop -> step.items
    }

    private fun toItem(e: TrackEntity) = QueueItem(
        seq = e.seq,
        localSession = e.localSession,
        kind = QueueKind.valueOf(e.kind),
        tripId = e.tripId,
        recordedAt = e.recordedAt,
        lat = e.lat,
        lng = e.lng,
        accuracyM = e.accuracyM,
    )

    companion object {
        const val MAX_PENDING = 5_000

        /** How far a corrected phone time may be off the server clock (ServerClock: half a second, plus margin). */
        const val CLOCK_ERROR_MS = 2_000L
        const val DEFAULT_MAX_HOURS = 14

        fun commandPath(kind: QueueKind): String = when (kind) {
            QueueKind.BREAK -> "break"
            QueueKind.RESUME -> "resume"
            else -> "stop"
        }

        private val BAD_REQUEST = setOf(400, 413, 422)

        fun outcomeOf(r: ApiResult<*>): Outcome = when (r) {
            is ApiResult.Ok -> Outcome.Ok
            ApiResult.Offline, ApiResult.Unauthorized -> Outcome.Network
            is ApiResult.Failure -> when {
                r.status == 409 -> Outcome.Conflict(r.code)
                r.status == 404 -> Outcome.NotFound
                // Only an answer about the positions themselves drops them; a refusal that may pass later
                // (subscription, forbidden for now, timeout, rate limit) keeps them for the next round.
                r.status in BAD_REQUEST -> Outcome.BadRequest
                else -> Outcome.Server
            }
        }
    }
}
