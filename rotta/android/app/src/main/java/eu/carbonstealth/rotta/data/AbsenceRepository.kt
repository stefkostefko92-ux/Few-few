package eu.carbonstealth.rotta.data

import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.core.AbsenceRules
import eu.carbonstealth.rotta.net.RottaJson
import kotlinx.serialization.SerializationException
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.YearMonth

const val ABSENCE_REQUEST = "ABSENCE_REQUEST"
const val MALATTIA_NOTICE = "MALATTIA_NOTICE"
const val ABSENCE_CANCEL = "ABSENCE_CANCEL"

/** What the three absence operations keep in the queue until they are sent; never a note, never a diagnosis. */
@Serializable
data class AbsencePayload(
    val kind: String? = null,
    val fromDate: String? = null,
    val toDate: String? = null,
    val minutes: Int? = null,
    val protocol: String? = null,
    val absenceId: String? = null,
) {
    companion object {
        /** Null for a payload this version cannot read: the operation is shown and sent as nothing rather than guessed. */
        fun of(op: OutboxOp): AbsencePayload? = op.payload?.let {
            try {
                RottaJson.decodeFromString(serializer(), it)
            } catch (_: SerializationException) {
                null
            } catch (_: IllegalArgumentException) {
                null
            }
        }
    }
}

/**
 * „Assenze“ in „Ore“ (android/SPEC inv. 49): leave asked for, sickness or injury told, an own request withdrawn — as
 * queued operations, idempotent by opId. The office decides; the phone only checks what the server would refuse.
 */
class AbsenceRepository(private val db: RottaDatabase, private val hours: HoursRepository) {
    /** „Chiedi ferie o permesso“: [minutes] only for part of one day. */
    suspend fun request(kind: AbsenceKind, from: LocalDate, to: LocalDate, minutes: Int?): HoursRepository.Result {
        if (kind !in AbsenceKind.REQUEST || AbsenceRules.problem(kind, from, to, minutes, null) != null) return HoursRepository.Result.Invalid
        return queueNew(ABSENCE_REQUEST, AbsencePayload(kind.name, from.toString(), to.toString(), minutes = minutes))
    }

    /** „Comunica malattia o infortunio sul lavoro“: the certificate number if given, trimmed; a blank one is left out. */
    suspend fun notice(kind: AbsenceKind, from: LocalDate, to: LocalDate, protocol: String?): HoursRepository.Result {
        val number = protocol?.trim()?.takeIf { it.isNotEmpty() }
        if (kind !in AbsenceKind.NOTICE || AbsenceRules.problem(kind, from, to, null, number) != null) return HoursRepository.Result.Invalid
        return queueNew(MALATTIA_NOTICE, AbsencePayload(kind.name, from.toString(), to.toString(), protocol = number))
    }

    /**
     * „Annulla richiesta“: only an own request of [month] the office has not decided, once. No new „Ho letto“ is
     * needed — withdrawing records nothing new.
     */
    suspend fun cancel(month: YearMonth, absenceId: String): HoursRepository.Result = db.withTransaction {
        val list = hours.cached(month)?.absences ?: return@withTransaction HoursRepository.Result.NotAllowed
        if (list.none { it.id == absenceId && it.status == "REQUESTED" }) return@withTransaction HoursRepository.Result.NotAllowed
        val queued = db.outbox().pendingHours().any { it.type == ABSENCE_CANCEL && AbsencePayload.of(it)?.absenceId == absenceId }
        if (queued) return@withTransaction HoursRepository.Result.NotAllowed
        db.outbox().insert(hours.op(ABSENCE_CANCEL, payload = encode(AbsencePayload(absenceId = absenceId))))
        HoursRepository.Result.Queued
    }

    /** A new record: the company records absences (the last answer has the list) and this information is read. */
    private suspend fun queueNew(type: String, payload: AbsencePayload): HoursRepository.Result = db.withTransaction {
        val snapshot = hours.latest() ?: return@withTransaction HoursRepository.Result.NotAllowed
        if (snapshot.absences == null) return@withTransaction HoursRepository.Result.NotAllowed
        if (!HoursRepository.infoRead(snapshot.info, db.outbox().pendingHours())) return@withTransaction HoursRepository.Result.NotAllowed
        db.outbox().insert(hours.op(type, payload = encode(payload)))
        HoursRepository.Result.Queued
    }

    private fun encode(p: AbsencePayload) = RottaJson.encodeToString(AbsencePayload.serializer(), p)
}
