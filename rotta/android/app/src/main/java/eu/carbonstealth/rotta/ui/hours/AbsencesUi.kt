package eu.carbonstealth.rotta.ui.hours

import androidx.compose.runtime.Immutable
import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.ABSENCE_CANCEL
import eu.carbonstealth.rotta.data.ABSENCE_REQUEST
import eu.carbonstealth.rotta.data.AbsencePayload
import eu.carbonstealth.rotta.data.MALATTIA_NOTICE
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.net.AbsenceDto
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

/** How a row is named. [COMMUNICATED]: sickness or injury told from the phone — told, never approved. */
enum class AbsenceState { QUEUED, REQUESTED, APPROVED, COMMUNICATED, REJECTED, CANCELLED, OTHER }

@Immutable
data class AbsenceRow(
    /** Null while the record waits in the queue. */
    val id: String?,
    /** The server's text: a kind this version does not know is shown neutrally. */
    val kind: String,
    val from: LocalDate?,
    val to: LocalDate?,
    val rawFrom: String,
    val rawTo: String,
    /** Part of one day; null — the whole day. */
    val minutes: Int?,
    val state: AbsenceState,
    /** A certificate number was given; the number is never shown. */
    val protocol: Boolean,
    val cancellable: Boolean,
    val cancelQueued: Boolean,
)

/** The „Assenze“ card (android/SPEC inv. 49); null in [HoursUi] when the company does not record absences. */
@Immutable
data class AbsencesUi(
    val rows: List<AbsenceRow>,
    /** New records: only on the current month, once „Ho letto“ is said. */
    val canAdd: Boolean,
    /** Today in Rome: the day pickers start here. */
    val today: LocalDate,
    /** The company is on CCNL Logistica: a sickness notice reminds of its 4 hours (art. 63). */
    val logistica: Boolean = false,
)

internal object AbsencesUiBuilder {
    const val LOGISTICA = "LOGISTICA_TRASPORTO_MERCI"

    fun build(
        month: YearMonth, isCurrent: Boolean, list: List<AbsenceDto>?, pending: List<OutboxOp>, infoRead: Boolean, nowMs: Long, ccnl: String?,
    ): AbsencesUi? {
        if (list == null) return null
        val cancels = pending.filter { it.type == ABSENCE_CANCEL }.mapNotNull { AbsencePayload.of(it)?.absenceId }.toSet()
        val server = list.map { a ->
            val state = stateOf(a)
            AbsenceRow(
                id = a.id, kind = a.kind, from = day(a.fromDate), to = day(a.toDate), rawFrom = a.fromDate, rawTo = a.toDate,
                minutes = a.minutes, state = state, protocol = a.protocol,
                cancellable = state == AbsenceState.REQUESTED && a.id.isNotEmpty() && a.id !in cancels,
                cancelQueued = a.id in cancels,
            )
        }
        // Like the server: the records that touch the month, and on the current month the next ones too.
        val first = month.atDay(1)
        val last = month.atEndOfMonth()
        val queued = pending.filter { it.type == ABSENCE_REQUEST || it.type == MALATTIA_NOTICE }.mapNotNull { op ->
            val p = AbsencePayload.of(op) ?: return@mapNotNull null
            val from = day(p.fromDate.orEmpty()) ?: return@mapNotNull null
            val to = day(p.toDate.orEmpty()) ?: return@mapNotNull null
            if (to.isBefore(first) || (!isCurrent && from.isAfter(last))) return@mapNotNull null
            AbsenceRow(
                id = null, kind = p.kind.orEmpty(), from = from, to = to, rawFrom = from.toString(), rawTo = to.toString(),
                minutes = p.minutes, state = AbsenceState.QUEUED, protocol = p.protocol != null, cancellable = false, cancelQueued = false,
            )
        }
        return AbsencesUi(
            server + queued, canAdd = isCurrent && infoRead, today = Instant.ofEpochMilli(nowMs).atZone(Times.ROME).toLocalDate(),
            logistica = ccnl == LOGISTICA,
        )
    }

    private fun stateOf(a: AbsenceDto): AbsenceState = when (a.status) {
        "REQUESTED" -> AbsenceState.REQUESTED
        "APPROVED" -> if (AbsenceKind.of(a.kind)?.notice == true && a.origin == "DRIVER") AbsenceState.COMMUNICATED else AbsenceState.APPROVED
        "REJECTED" -> AbsenceState.REJECTED
        "CANCELLED" -> AbsenceState.CANCELLED
        else -> AbsenceState.OTHER
    }

    private fun day(text: String): LocalDate? = runCatching { LocalDate.parse(text) }.getOrNull()
}
