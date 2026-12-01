package eu.carbonstealth.rotta.data

import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.Money
import eu.carbonstealth.rotta.core.ServerClock
import java.util.UUID

/** Driver actions: written to the outbox first, so the screen shows them at once (android/SPEC inv. 7). */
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
