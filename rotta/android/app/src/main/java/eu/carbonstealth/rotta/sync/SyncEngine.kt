package eu.carbonstealth.rotta.sync

import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.BrandRepository
import eu.carbonstealth.rotta.data.ChatRepository
import eu.carbonstealth.rotta.data.ChecklistPayload
import eu.carbonstealth.rotta.net.RottaJson
import eu.carbonstealth.rotta.data.DelayReason
import eu.carbonstealth.rotta.data.ABSENCE_CANCEL
import eu.carbonstealth.rotta.data.ABSENCE_REQUEST
import eu.carbonstealth.rotta.data.AbsencePayload
import eu.carbonstealth.rotta.core.HoursInfoText
import eu.carbonstealth.rotta.data.HOURS_INFO_ACK
import eu.carbonstealth.rotta.data.MALATTIA_NOTICE
import eu.carbonstealth.rotta.data.HoursRejection
import eu.carbonstealth.rotta.data.HoursRepository
import eu.carbonstealth.rotta.data.MONTH_CONFIRM
import eu.carbonstealth.rotta.data.MONTH_DISPUTE
import eu.carbonstealth.rotta.data.MonthPayload
import eu.carbonstealth.rotta.data.SHIFT_PUNCH
import eu.carbonstealth.rotta.data.MessageEntity
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.data.ProofRepository
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.STOP_READ
import eu.carbonstealth.rotta.data.TripRepository
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.OpResultDto
import eu.carbonstealth.rotta.net.SyncOpDto
import eu.carbonstealth.rotta.notify.AppVisibility
import eu.carbonstealth.rotta.notify.NotificationPlanner
import eu.carbonstealth.rotta.notify.Notifier
import eu.carbonstealth.rotta.notify.TripSnapshot
import eu.carbonstealth.rotta.push.PushChannel
import eu.carbonstealth.rotta.sync.BatchSender.Answer
import eu.carbonstealth.rotta.tracking.TrackingRepository
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import java.time.LocalDate

/**
 * One full round: actions, chat, proofs, the tracking queue, then a fresh snapshot and the notices it brings
 * (android/SPEC inv. 7–9, 17, 33–34).
 */
class SyncEngine(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val trips: TripRepository,
    private val proofs: ProofRepository,
    private val tracking: TrackingRepository,
    private val state: AppState,
    private val clock: ServerClock,
    private val chat: ChatRepository = ChatRepository(db, api, clock, state),
    private val push: PushChannel? = null,
    private val brand: BrandRepository? = null,
    private val hours: HoursRepository? = null,
    private val notifier: Notifier = Notifier { },
) {
    enum class Result { Done, RetryLater, TrackingRevoked }

    /** The periodic and the on-demand work may overlap: one round at a time keeps the queues in order. */
    private val lock = Mutex()

    suspend fun run(): Result = lock.withLock { round() }

    private suspend fun round(): Result {
        // No call until the temporary password is changed: the server would answer 403 to all (inv. 30).
        if (state.identity.value == null || state.mustChangePassword.value) return Result.Done
        val before = db.trips().versions().associate { it.id to it.version }
        val actions = pushOutbox()
        val sent = chat.push()
        // News first, uploads after: a push opens only a few seconds, and photos can take all of them.
        // Pull and notice are not cancelled half-way: rows written without their notice would never be told.
        val (pulled, fresh) = withContext(NonCancellable) {
            val pulled = trips.pull() is ApiResult.Ok
            // The hours at every round, so a punch that just left the queue shows as the server's (inv. 48).
            if (!state.demo.value) hours?.refresh()
            val history = chat.neverPulled()
            // A send without an answer may already be on the server: its copy waits for the answer (inv. 33).
            val fresh = if (sent) chat.pull() else null
            chat.purge(clock.now())
            tell(before, pulled, if (history) emptyList() else fresh.orEmpty())
            pulled to fresh
        }
        val files = proofs.upload(api)
        val uplink = tracking.uplink()
        refreshProfile()
        refreshChecklist()
        registerPush()
        state.setClockWrong(clock.isWrong)
        return when {
            uplink == TrackingRepository.Uplink.NotAuthorized -> Result.TrackingRevoked
            !actions || !sent || !files || uplink == TrackingRepository.Uplink.RetryLater || !pulled || fresh == null ->
                Result.RetryLater
            else -> Result.Done
        }
    }

    /** New office messages, new trips and changed trips for today and tomorrow; on screen only new trips (inv. 34). */
    private suspend fun tell(before: Map<String, Int>, pulled: Boolean, fresh: List<MessageEntity>) {
        val first = !state.tripsSnapshotTaken
        if (pulled) state.markTripsSnapshot()
        val foreground = AppVisibility.foreground
        val after = if (pulled) {
            db.trips().snapshots().map { TripSnapshot(it.id, it.date, it.version, it.stops, it.label, it.status) }
        } else {
            emptyList()
        }
        val today = LocalDate.now()
        notifier.post(
            NotificationPlanner.plan(before, after, fresh.map { it.body }, today.toString(), today.plusDays(1).toString(), first, foreground),
        )
    }

    /**
     * The push id reaches the server once per device and id (android/SPEC inv. 35). The registration is asked only
     * here — for a signed-in driver — and renewed once a day, as Firebase advises when auto-init is off. Best
     * effort: without push the periodic sync still works, so a failure only means "try on the next round".
     *
     * A server that dropped the id after an error from FCM says so (`pushRegistered: false`, server inv. 87): the
     * id goes again in this round, and the registration is asked again — at most once an hour — since FCM may have
     * dropped the id itself.
     */
    private suspend fun registerPush() {
        val channel = push ?: return
        if (state.demo.value) return
        val device = state.identity.value?.deviceId?.takeIf { it.isNotEmpty() } ?: return
        val now = clock.now()
        val lost = serverHasPush == false && state.pushId?.let { state.pushSentFor(device, it) } == true
        if (state.pushId == null || now - state.pushAskedAt > PUSH_RENEW_MS || (lost && now - state.pushAskedAt > PUSH_REASK_MS)) {
            // Marked only when Firebase could start: details saved later in the master panel register at once.
            if (channel.register()) state.markPushAsked(now)
        }
        val id = state.pushId ?: return
        if (state.pushSentFor(device, id) && serverHasPush != false) return
        if (api.pushToken(id) is ApiResult.Ok) {
            state.markPushSent(device, id)
            serverHasPush = true
        }
    }

    /** The company's pre-trip check; on any failure the last one stays (inv. 38). */
    private suspend fun refreshChecklist() {
        val r = api.checklist()
        if (r is ApiResult.Ok) state.setChecklist(r.value.template)
    }

    /** What the last `tracking/me` said about this device's push id; null — unknown or an older server. */
    @Volatile private var serverHasPush: Boolean? = null

    suspend fun refreshProfile() {
        val me = api.trackingMe()
        if (me is ApiResult.Ok) {
            serverHasPush = me.value.pushRegistered
            state.setProfile(me.value.profile)
            state.setPushConfig(me.value.push)
            // Older servers send no company: the last mark stays (inv. 42).
            me.value.company?.let { brand?.apply(it) }
        }
    }

    /** True when every pending action got an answer. */
    private suspend fun pushOutbox(): Boolean {
        val pending = dropUnsendable(db.outbox().pending())
        if (pending.isEmpty()) return true
        val out = BatchSender.send(pending, maxBatch = MAX_OPS) { batch ->
            when (val r = api.sync(batch.map { dto(it) })) {
                is ApiResult.Ok -> {
                    val byId = r.value.results.associateBy(OpResultDto::opId)
                    apply(batch, byId)
                    Answer.Accepted(batch.associateWith { byId[it.opId]?.status ?: "APPLIED" })
                }
                // Only a 400 (or a body too large) speaks about the operations; any other answer — 403, 404, 408,
                // 409, a proxy page — says nothing about them, so they stay queued (android/SPEC inv. 8).
                is ApiResult.Failure -> if (r.status == 400 || r.status == 413) Answer.BadRequest else Answer.Retry
                ApiResult.Offline, ApiResult.Unauthorized -> Answer.Retry
            }
        }
        // A refused absence keeps nothing on the phone — its kind and number are art. 9 data (inv. 49) — and is said once.
        val (absences, others) = out.rejected.partition { it.type in ABSENCE_TYPES }
        if (others.isNotEmpty()) db.outbox().reject(others.map { it.opId })
        if (absences.isNotEmpty()) {
            db.outbox().delete(absences.map { it.opId })
            state.setHoursRejected(HoursRejection.ABSENCE)
        }
        return !out.stoppedEarly
    }

    /**
     * What never leaves the phone: a read queued before the company turned „Letta“ off — the last profile known
     * decides, the server writes nothing in that case either (android/SPEC inv. 47, server inv. 86) — and an absence
     * this version cannot read, dropped rather than guessed and said once (inv. 49).
     */
    private suspend fun dropUnsendable(pending: List<OutboxOp>): List<OutboxOp> {
        val readsOff = state.profile.value?.readReceipts == null
        val (drop, rest) = pending.partition {
            (readsOff && it.type == STOP_READ) || (it.type in ABSENCE_TYPES && AbsencePayload.of(it) == null)
        }
        if (drop.isNotEmpty()) db.outbox().delete(drop.map { it.opId })
        if (drop.any { it.type in ABSENCE_TYPES }) state.setHoursRejected(HoursRejection.ABSENCE)
        // A payload that no longer reads (a damaged row, an older format) would throw on every round and hold back
        // everything queued after it: set aside like a refused operation and said once.
        val (broken, ok) = rest.partition { !readable(it) }
        if (broken.isNotEmpty()) db.outbox().reject(broken.map { it.opId })
        if (broken.any { it.type == MONTH_CONFIRM || it.type == MONTH_DISPUTE }) state.setHoursRejected(HoursRejection.MONTH)
        return ok
    }

    private fun readable(op: OutboxOp): Boolean = try {
        when (op.type) {
            "CHECKLIST_SUBMIT" -> RottaJson.decodeFromString(ChecklistPayload.serializer(), op.payload.orEmpty())
            MONTH_CONFIRM, MONTH_DISPUTE -> RottaJson.decodeFromString(MonthPayload.serializer(), op.payload.orEmpty())
        }
        true
    } catch (_: SerializationException) {
        false
    } catch (_: IllegalArgumentException) {
        false
    }

    private suspend fun apply(batch: List<OutboxOp>, results: Map<String, OpResultDto>) {
        for (op in batch) {
            val r = results[op.opId] ?: continue
            val stop = r.stop
            when (r.status) {
                // A punch the server refused (wrong order, closed month, clock ahead), an answer about a month the
                // office changed meanwhile, or an absence (overlap, closed month, information changed, module off):
                // said once, never tried again; the next read shows the month as it is now.
                "CONFLICT" -> if (op.type == SHIFT_PUNCH) {
                    state.setHoursRejected(HoursRejection.PUNCH)
                } else if (op.type == MONTH_CONFIRM || op.type == MONTH_DISPUTE) {
                    state.setHoursRejected(HoursRejection.MONTH)
                } else if (op.type in ABSENCE_TYPES) {
                    state.setHoursRejected(HoursRejection.ABSENCE)
                } else if (op.type in HOURS_TYPES) {
                    // An old „Ho letto“: the next read asks for the new version.
                } else {
                    db.trips().markConflict(op.stopId)
                    if (stop != null) db.trips().applyServerState(stop.id, stop.status, stop.outcomeCode)
                }
                "APPLIED" -> {
                    if (stop != null && op.type != "PARCEL_SCAN") db.trips().applyServerState(stop.id, stop.status, stop.outcomeCode)
                    if (op.type == STOP_READ) op.version?.let { db.trips().markRead(op.stopId, it) }
                    if (op.type == ABSENCE_CANCEL) AbsencePayload.of(op)?.absenceId?.let { hours?.markCancelled(it) }
                }
            }
        }
        db.outbox().delete(batch.filter { it.opId in results }.map { it.opId })
    }

    private suspend fun dto(op: OutboxOp): SyncOpDto = when (op.type) {
        "STOP_COMPLETE" -> SyncOpDto.StopComplete(
            op.opId, op.stopId, Times.format(op.at), op.outcomeCode, op.note, op.collectedCents,
            proofCount = db.proofs().countForStop(op.stopId),
        )
        "ODOMETER" -> SyncOpDto.Odometer(op.opId, op.tripId.orEmpty(), op.outcomeCode.orEmpty(), op.km ?: 0, Times.format(op.at))
        "CHECKLIST_SUBMIT" -> {
            val p = RottaJson.decodeFromString(ChecklistPayload.serializer(), op.payload.orEmpty())
            SyncOpDto.ChecklistSubmit(op.opId, op.tripId.orEmpty(), p.templateId, p.answers, Times.format(op.at))
        }
        "STOP_DELAY" -> SyncOpDto.StopDelay(
            op.opId, op.stopId, op.outcomeCode ?: DelayReason.OTHER.name, op.minutes ?: DelayReason.MINUTES_RANGE.first, op.note,
            Times.format(op.at),
        )
        "STOP_FAIL" -> SyncOpDto.StopFail(op.opId, op.stopId, Times.format(op.at), op.outcomeCode.orEmpty(), op.note)
        STOP_READ -> SyncOpDto.StopRead(op.opId, op.stopId, op.version ?: 0)
        SHIFT_PUNCH -> SyncOpDto.ShiftPunch(op.opId, op.outcomeCode.orEmpty(), Times.format(op.at))
        HOURS_INFO_ACK -> SyncOpDto.HoursInfoAck(op.opId, op.payload.orEmpty(), HoursInfoText.REV)
        MONTH_CONFIRM, MONTH_DISPUTE -> {
            val p = RottaJson.decodeFromString(MonthPayload.serializer(), op.payload.orEmpty())
            if (op.type == MONTH_CONFIRM) {
                SyncOpDto.MonthConfirm(op.opId, p.month, p.version, p.otherEmployer ?: false, p.otherWeeks?.takeIf { p.otherEmployer == true })
            } else {
                SyncOpDto.MonthDispute(op.opId, p.month, p.version, p.note.orEmpty())
            }
        }
        ABSENCE_REQUEST, MALATTIA_NOTICE, ABSENCE_CANCEL -> absenceDto(op)
        else -> SyncOpDto.ParcelScan(op.opId, op.stopId, op.barcode.orEmpty(), Times.format(op.at))
    }

    /** An unreadable payload was dropped before ([dropUnsendable]); the empty one only satisfies the type. */
    private fun absenceDto(op: OutboxOp): SyncOpDto {
        val p = AbsencePayload.of(op) ?: AbsencePayload()
        return when (op.type) {
            ABSENCE_REQUEST -> SyncOpDto.AbsenceRequest(op.opId, p.kind.orEmpty(), p.fromDate.orEmpty(), p.toDate.orEmpty(), p.minutes)
            MALATTIA_NOTICE -> SyncOpDto.MalattiaNotice(op.opId, p.kind.orEmpty(), p.fromDate.orEmpty(), p.toDate.orEmpty(), p.protocol)
            else -> SyncOpDto.AbsenceCancel(op.opId, p.absenceId.orEmpty())
        }
    }

    private companion object {
        const val MAX_OPS = 200
        val ABSENCE_TYPES = setOf(ABSENCE_REQUEST, MALATTIA_NOTICE, ABSENCE_CANCEL)
        val HOURS_TYPES = setOf(HOURS_INFO_ACK, MONTH_CONFIRM, MONTH_DISPUTE)
        const val PUSH_RENEW_MS = 86_400_000L
        const val PUSH_REASK_MS = 3_600_000L
    }
}
