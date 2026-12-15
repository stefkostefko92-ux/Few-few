package eu.carbonstealth.rotta.data

import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.Money
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.net.ChecklistAnswerDto
import eu.carbonstealth.rotta.net.RottaJson
import kotlinx.serialization.Serializable
import java.util.UUID

enum class OdometerKind { START, END }

data class OdometerState(val start: Int?, val end: Int?)

const val MAX_TRIP_KM = 2000
const val MAX_ODOMETER = 9_999_999

/** One answer of the pre-trip check: [ok] is "yes", a "no" may carry a note for the office. */
data class ChecklistAnswer(val itemId: String, val ok: Boolean, val note: String?)

/** What a CHECKLIST_SUBMIT keeps in the queue until it is sent. */
@Serializable
data class ChecklistPayload(val templateId: String, val answers: List<ChecklistAnswerDto>)

/** Driver actions: written to the outbox first, so the screen shows them at once (android/SPEC inv. 7). */
const val STOP_READ = "STOP_READ"

/** The stop at the company's base that ends a trip (server inv. 89). */
const val RETURN_KIND = "RETURN"

class ActionRepository(private val db: RottaDatabase, private val clock: ServerClock) {
    sealed interface Result {
        data object Queued : Result
        data object AlreadyClosed : Result
        data object Invalid : Result
    }

    suspend fun closeStop(stopId: String, outcome: Outcome, note: String?, collectedCents: Long?): Result {
        val cleanNote = note?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanNote != null && cleanNote.length > Limits.NOTE) return Result.Invalid
        if (collectedCents != null && collectedCents !in 0..Money.MAX_CENTS) return Result.Invalid
        return db.withTransaction {
            if (db.outbox().pendingCloseCount(stopId) > 0) return@withTransaction Result.AlreadyClosed
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = outcome.opType,
                    stopId = stopId,
                    outcomeCode = outcome.code,
                    note = cleanNote,
                    collectedCents = if (outcome.closesAsDone) collectedCents else null,
                    barcode = null,
                    at = clock.now(),
                ),
            )
            db.trips().clearConflict(stopId)
            Result.Queued
        }
    }

    /**
     * „Sono arrivato in sede“ (android/SPEC inv. 47, server inv. 89): the return to base closes as DONE with one tap,
     * without a note, cash or proofs. Only the return; a delivery or a pickup goes through „Completa“.
     */
    suspend fun arriveAtBase(stop: StopView): Result =
        if (stop.kind != RETURN_KIND) Result.Invalid else closeStop(stop.id, Outcome.DONE, null, null)

    /**
     * „Letta“ (android/SPEC inv. 47): the driver opened a stop still to do. Only when the company turned it on
     * (`enabled`, from the profile); one STOP_READ per version, without the time — nothing when the server or the
     * queue already has it. True when one was queued.
     */
    suspend fun markRead(stop: StopView, enabled: Boolean): Boolean {
        if (!enabled || stop.effectiveStatus != "PENDING" || stop.readCurrent) return false
        return db.withTransaction {
            if ((db.outbox().pendingReadVersion(stop.id) ?: -1) >= stop.version) return@withTransaction false
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = STOP_READ,
                    stopId = stop.id,
                    outcomeCode = null,
                    note = null,
                    collectedCents = null,
                    barcode = null,
                    at = clock.now(),
                    version = stop.version,
                ),
            )
            true
        }
    }

    /** "Segnala ritardo": the office and the customer's link learn the new arrival (android/SPEC inv. 37). */
    suspend fun reportDelay(stopId: String, reason: DelayReason, minutes: Int, note: String?): Result {
        val cleanNote = note?.trim()?.takeIf { it.isNotEmpty() }
        if (minutes !in DelayReason.MINUTES_RANGE) return Result.Invalid
        if (cleanNote != null && cleanNote.length > DelayReason.NOTE_MAX) return Result.Invalid
        return db.withTransaction {
            if (db.outbox().pendingCloseCount(stopId) > 0) return@withTransaction Result.AlreadyClosed
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = "STOP_DELAY",
                    stopId = stopId,
                    outcomeCode = reason.name,
                    note = cleanNote,
                    collectedCents = null,
                    barcode = null,
                    at = clock.now(),
                    minutes = minutes,
                ),
            )
            Result.Queued
        }
    }

    /**
     * The pre-trip check (android/SPEC inv. 38): every question answered once, a note only up to 500 characters,
     * one per trip. [itemIds] are the template's questions.
     */
    suspend fun submitChecklist(tripId: String, templateId: String, itemIds: List<String>, answers: List<ChecklistAnswer>): Result {
        val clean = answers.map { it.copy(note = it.note?.trim()?.takeIf(String::isNotEmpty)) }
        if (clean.map { it.itemId }.toSet() != itemIds.toSet() || clean.size != itemIds.size) return Result.Invalid
        if (clean.any { (it.note?.length ?: 0) > DelayReason.NOTE_MAX }) return Result.Invalid
        val payload = RottaJson.encodeToString(
            ChecklistPayload.serializer(),
            ChecklistPayload(templateId, clean.map { ChecklistAnswerDto(it.itemId, it.ok, it.note) }),
        )
        return db.withTransaction {
            if (db.outbox().checklistPendingCount(tripId) > 0) return@withTransaction Result.AlreadyClosed
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = "CHECKLIST_SUBMIT",
                    stopId = "",
                    outcomeCode = null,
                    note = null,
                    collectedCents = null,
                    barcode = null,
                    at = clock.now(),
                    tripId = tripId,
                    payload = payload,
                ),
            )
            Result.Queued
        }
    }

    /** What the phone knows of a trip's odometer: the server's readings, or the ones still in the queue. */
    suspend fun odometer(tripId: String): OdometerState {
        val trip = db.trips().trip(tripId)
        return OdometerState(
            start = trip?.odometerStartKm ?: db.outbox().pendingOdometer(tripId, OdometerKind.START.name),
            end = trip?.odometerEndKm ?: db.outbox().pendingOdometer(tripId, OdometerKind.END.name),
        )
    }

    /**
     * The odometer at the start or at the end of the trip (android/SPEC inv. 40): once each, the end not before the
     * start and at most [MAX_TRIP_KM] after it — the same rules as the server.
     */
    suspend fun recordOdometer(tripId: String, kind: OdometerKind, km: Int): Result {
        if (km !in 0..MAX_ODOMETER) return Result.Invalid
        return db.withTransaction {
            val now = odometer(tripId)
            if ((if (kind == OdometerKind.START) now.start else now.end) != null) return@withTransaction Result.AlreadyClosed
            val start = if (kind == OdometerKind.START) km else now.start
            val end = if (kind == OdometerKind.END) km else now.end
            if (start != null && end != null && (end < start || end - start > MAX_TRIP_KM)) return@withTransaction Result.Invalid
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = "ODOMETER",
                    stopId = "",
                    outcomeCode = kind.name,
                    note = null,
                    collectedCents = null,
                    barcode = null,
                    at = clock.now(),
                    tripId = tripId,
                    km = km,
                ),
            )
            Result.Queued
        }
    }

    suspend fun scanParcel(stopId: String, raw: String): Result {
        val barcode = raw.trim()
        if (barcode.isEmpty() || barcode.length > Limits.BARCODE) return Result.Invalid
        val at = clock.now()
        db.withTransaction {
            db.trips().upsertParcels(listOf(ParcelEntity(stopId, barcode, at)))
            db.outbox().insert(
                OutboxOp(
                    opId = UUID.randomUUID().toString(),
                    type = "PARCEL_SCAN",
                    stopId = stopId,
                    outcomeCode = null,
                    note = null,
                    collectedCents = null,
                    barcode = barcode,
                    at = at,
                ),
            )
        }
        return Result.Queued
    }
}
