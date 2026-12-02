package eu.carbonstealth.rotta.sync

import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.data.ProofRepository
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.TripRepository
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.OpResultDto
import eu.carbonstealth.rotta.net.SyncOpDto
import eu.carbonstealth.rotta.sync.BatchSender.Answer
import eu.carbonstealth.rotta.tracking.TrackingRepository
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** One full round: actions, proofs, the tracking queue, then a fresh snapshot (android/SPEC inv. 7–9, 17). */
class SyncEngine(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val trips: TripRepository,
    private val proofs: ProofRepository,
    private val tracking: TrackingRepository,
    private val state: AppState,
    private val clock: ServerClock,
) {
    enum class Result { Done, RetryLater, TrackingRevoked }

    /** The periodic and the on-demand work may overlap: one round at a time keeps the queues in order. */
    private val lock = Mutex()

    suspend fun run(): Result = lock.withLock { round() }

    private suspend fun round(): Result {
        // No call until the temporary password is changed: the server would answer 403 to all (inv. 30).
        if (state.identity.value == null || state.mustChangePassword.value) return Result.Done
        val actions = pushOutbox()
        val files = proofs.upload(api)
        val uplink = tracking.uplink()
        val pulled = trips.pull() is ApiResult.Ok
        refreshProfile()
        state.setClockWrong(clock.isWrong)
        return when {
            uplink == TrackingRepository.Uplink.NotAuthorized -> Result.TrackingRevoked
            !actions || !files || uplink == TrackingRepository.Uplink.RetryLater || !pulled -> Result.RetryLater
            else -> Result.Done
        }
    }

    suspend fun refreshProfile() {
        val me = api.trackingMe()
        if (me is ApiResult.Ok) state.setProfile(me.value.profile)
    }

    /** True when every pending action got an answer. */
    private suspend fun pushOutbox(): Boolean {
        val pending = db.outbox().pending()
        if (pending.isEmpty()) return true
        val out = BatchSender.send(pending, maxBatch = MAX_OPS) { batch ->
            when (val r = api.sync(batch.map(::dto))) {
                is ApiResult.Ok -> {
                    val byId = r.value.results.associateBy(OpResultDto::opId)
                    apply(batch, byId)
                    Answer.Accepted(batch.associateWith { byId[it.opId]?.status ?: "APPLIED" })
                }
                is ApiResult.Failure ->
                    if (r.status in 400..499 && r.status != 401 && r.status != 429) Answer.BadRequest else Answer.Retry
                ApiResult.Offline, ApiResult.Unauthorized -> Answer.Retry
            }
        }
        if (out.rejected.isNotEmpty()) db.outbox().reject(out.rejected.map { it.opId })
        return !out.stoppedEarly
    }

    private suspend fun apply(batch: List<OutboxOp>, results: Map<String, OpResultDto>) {
        for (op in batch) {
            val r = results[op.opId] ?: continue
            val stop = r.stop
            when (r.status) {
                "CONFLICT" -> {
                    db.trips().markConflict(op.stopId)
                    if (stop != null) db.trips().applyServerState(stop.id, stop.status, stop.outcomeCode)
                }
                "APPLIED" -> if (stop != null && op.type != "PARCEL_SCAN") {
                    db.trips().applyServerState(stop.id, stop.status, stop.outcomeCode)
                }
            }
        }
        db.outbox().delete(batch.filter { it.opId in results }.map { it.opId })
    }

    private fun dto(op: OutboxOp): SyncOpDto = when (op.type) {
        "STOP_COMPLETE" -> SyncOpDto.StopComplete(op.opId, op.stopId, Times.format(op.at), op.outcomeCode, op.note, op.collectedCents)
        "STOP_FAIL" -> SyncOpDto.StopFail(op.opId, op.stopId, Times.format(op.at), op.outcomeCode.orEmpty(), op.note)
        else -> SyncOpDto.ParcelScan(op.opId, op.stopId, op.barcode.orEmpty(), Times.format(op.at))
    }

    private companion object {
        const val MAX_OPS = 200
    }
}
