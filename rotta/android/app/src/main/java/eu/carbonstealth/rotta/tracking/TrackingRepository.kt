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

    /** Keeps a fix only while the run is active and only at the profile's pace (inv. 15–16, 19). */
    suspend fun record(localId: String, phoneTime: Long, lat: Double, lng: Double, accuracyM: Float?): Boolean =
        db.withTransaction {
            val session = db.track().session(localId) ?: return@withTransaction false
            if (session.state != TrackSessionEntity.ACTIVE) return@withTransaction false
            val at = clock.correct(phoneTime)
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

    private suspend fun send(step: Step): Outcome = when (step) {
        is Step.Start -> {
            val r = api.startTracking(step.item.tripId.orEmpty())
            if (r is ApiResult.Ok) db.track().setServerId(step.item.localSession, r.value.sessionId)
            outcomeOf(r)
        }
        is Step.Positions -> outcomeOf(
            api.positions(
                step.sessionId,
                step.items.map { SampleDto(Times.format(it.recordedAt), it.lat ?: 0.0, it.lng ?: 0.0, it.accuracyM) },
            ),
        )
        is Step.Command -> outcomeOf(api.trackingCommand(commandPath(step.item.kind), step.sessionId))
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
        const val DEFAULT_MAX_HOURS = 14

        fun commandPath(kind: QueueKind): String = when (kind) {
            QueueKind.BREAK -> "break"
            QueueKind.RESUME -> "resume"
            else -> "stop"
        }

        fun outcomeOf(r: ApiResult<*>): Outcome = when (r) {
            is ApiResult.Ok -> Outcome.Ok
            ApiResult.Offline, ApiResult.Unauthorized -> Outcome.Network
            is ApiResult.Failure -> when {
                r.status == 409 -> Outcome.Conflict(r.code)
                r.status == 404 -> Outcome.NotFound
                r.status == 429 || r.status >= 500 || r.status == 401 -> Outcome.Server
                else -> Outcome.BadRequest
            }
        }
    }
}
