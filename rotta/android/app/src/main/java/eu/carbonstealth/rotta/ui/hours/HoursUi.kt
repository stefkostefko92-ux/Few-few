package eu.carbonstealth.rotta.ui.hours

import androidx.compose.runtime.Immutable
import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.core.HoursMonths
import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.core.ShiftRules
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.HoursRejection
import eu.carbonstealth.rotta.data.HoursRepository
import eu.carbonstealth.rotta.data.MONTH_CONFIRM
import eu.carbonstealth.rotta.data.MONTH_DISPUTE
import eu.carbonstealth.rotta.data.MonthPayload
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.data.SHIFT_PUNCH
import eu.carbonstealth.rotta.net.CorrectionDto
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.HoursWeekDto
import eu.carbonstealth.rotta.net.OtherWeekDto
import eu.carbonstealth.rotta.net.HoursTotalsDto
import eu.carbonstealth.rotta.net.RottaJson
import kotlinx.serialization.SerializationException
import java.time.LocalDate
import java.time.YearMonth

/** A punch of today: [kind] is the server's text (a newer one is shown neutrally); [pending] = still in the queue. */
@Immutable
data class PunchRow(val kind: String, val atMs: Long?, val pending: Boolean)

@Immutable
data class DayRow(
    val date: LocalDate?,
    val rawDate: String,
    /** TACHO, APP, MIXED, OFFICE — or a value of a newer server, or null. */
    val source: String?,
    val workMin: Int,
    val holiday: Boolean,
    /** Minutes of an approved absence; never its kind. */
    val absenceMin: Int,
    val warnings: List<String>,
)

@Immutable
data class MonthUi(
    val month: YearMonth,
    val isCurrent: Boolean,
    val canNext: Boolean,
    /** OPEN, CLOSED, CONFIRMED, DISPUTED — or anything a newer server says. */
    val status: String,
    val confirmedAtMs: Long?,
    val days: List<DayRow>,
    val totals: HoursTotalsDto?,
    /** The weeks that end in the month, for the hours at other employers (each week belongs to one month). */
    val weeks: List<HoursWeekDto>,
    /** What the office changed, each with its reason. */
    val corrections: List<CorrectionDto>,
    /** The answer („Confermo“ or „Segnalo“) waits in the queue. */
    val answerPending: Boolean,
    val canDownload: Boolean,
)

/** What „Ore“ draws; built by [HoursUiBuilder] from the cache and the queue, so the screen holds no logic. */
@Immutable
data class HoursUi(
    /** False until the server's first answer for this month is on the phone. */
    val loaded: Boolean,
    /** „Ho letto“ is said (by the server, or queued here): the punches are open. */
    val infoRead: Boolean,
    val month: MonthUi,
    /** The information of the company; null only from a server that sent none. */
    val info: HoursInfoDto?,
    /** False: no shift card and no reminder; the month, the information and the sheet stay. */
    val punches: Boolean,
    /** Only for the current month (and only with [punches]). */
    val showShift: Boolean,
    val shiftButtons: List<ShiftKind>,
    val today: List<PunchRow>,
    /** The server refused a punch or the month's answer: shown until the driver closes it. */
    val rejected: HoursRejection?,
    val downloading: Boolean,
    /** Null: the company does not record absences (or an older server) — no card, no operation. */
    val absences: AbsencesUi?,
)

class HoursActions(
    val acknowledge: () -> Unit = {},
    val punch: (ShiftKind) -> Unit = {},
    val previousMonth: () -> Unit = {},
    val nextMonth: () -> Unit = {},
    val confirm: (otherEmployer: Boolean, weeks: List<OtherWeekDto>) -> Unit = { _, _ -> },
    /** Only an https address is opened (the server's text is not trusted further than that). */
    val openNotice: (String) -> Unit = {},
    val dispute: (note: String) -> Unit = {},
    val download: () -> Unit = {},
    val dismissRejected: () -> Unit = {},
    val requestAbsence: (AbsenceKind, LocalDate, LocalDate, minutes: Int?) -> Unit = { _, _, _, _ -> },
    val noticeAbsence: (AbsenceKind, LocalDate, LocalDate, protocol: String?) -> Unit = { _, _, _, _ -> },
    val cancelAbsence: (absenceId: String) -> Unit = {},
)

object HoursUiBuilder {
    fun build(
        month: YearMonth,
        current: YearMonth,
        snapshot: HoursResponse?,
        pending: List<OutboxOp>,
        rejected: HoursRejection?,
        downloading: Boolean,
        nowMs: Long,
    ): HoursUi {
        val isCurrent = month == current
        val info = snapshot?.info
        // Like the server: no information, no punch (it answers CONFLICT without one).
        val ack = HoursRepository.infoRead(info, pending)
        val punchesOn = snapshot?.punches == true
        val shift = isCurrent && punchesOn && info != null
        val punches = pending.filter { it.type == SHIFT_PUNCH }
        val answer = pending.any { (it.type == MONTH_CONFIRM || it.type == MONTH_DISPUTE) && monthOf(it) == month.toString() }
        // The copy may be from before midnight in Rome: only the punches of today's date are today's.
        val today = (snapshot?.today.orEmpty().filter { HoursMonths.sameDay(it.at, nowMs) }.map { PunchRow(it.kind, Times.parse(it.at), false) } +
            punches.map { PunchRow(it.outcomeCode.orEmpty(), it.at, true) }).sortedBy { it.atMs ?: Long.MAX_VALUE }
        val status = snapshot?.status.orEmpty()
        return HoursUi(
            loaded = snapshot != null,
            infoRead = ack,
            month = MonthUi(
                month = month,
                isCurrent = isCurrent,
                canNext = month < current,
                status = status,
                confirmedAtMs = Times.parse(snapshot?.confirmedAt),
                days = snapshot?.days.orEmpty().map {
                    DayRow(runCatching { LocalDate.parse(it.date) }.getOrNull(), it.date, it.source, it.workMin, it.holiday, it.absenceMin, it.warnings)
                },
                totals = snapshot?.totals,
                weeks = snapshot?.weeks.orEmpty(),
                corrections = snapshot?.corrections.orEmpty(),
                answerPending = answer,
                canDownload = status == "CLOSED" || status == "CONFIRMED" || status == "DISPUTED",
            ),
            info = info,
            punches = punchesOn,
            showShift = shift,
            shiftButtons = if (shift && ack) {
                ShiftRules.next(snapshot.lastPunch?.kind, punches.mapNotNull { it.outcomeCode })
            } else {
                emptyList()
            },
            today = if (shift) today else emptyList(),
            rejected = rejected,
            downloading = downloading,
            absences = AbsencesUiBuilder.build(month, isCurrent, snapshot?.absences, pending, ack, nowMs, snapshot?.ccnl),
        )
    }

    /** „7,5“ or „7.5“ hours → minutes, 0..4200 (70 h a week); anything else is null. */
    fun parseWeekHours(text: String): Int? {
        val hours = text.trim().replace(',', '.').toDoubleOrNull() ?: return null
        val minutes = Math.round(hours * 60).toInt()
        return minutes.takeIf { hours.isFinite() && it in 0..HoursRepository.WEEK_MAX_MIN }
    }

    private fun monthOf(op: OutboxOp): String? = try {
        op.payload?.let { RottaJson.decodeFromString(MonthPayload.serializer(), it).month }
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }
}
