package eu.carbonstealth.rotta.core

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** The kinds of absence (server inv. 92). The kind is special data (art. 9 GDPR): it goes to the server and nowhere else. */
enum class AbsenceKind {
    FERIE, PERMESSO, EX_FESTIVITA, MALATTIA, INFORTUNIO, CONGEDO, ALTRO;

    /** Sickness and injury are told, not asked for; only they carry a certificate number. */
    val notice: Boolean get() = this in NOTICE

    companion object {
        /** What the driver asks for; the office decides. */
        val REQUEST = listOf(FERIE, PERMESSO, EX_FESTIVITA)

        /** What the driver tells the office. */
        val NOTICE = listOf(MALATTIA, INFORTUNIO)

        /** Null for a kind this version does not know (a newer server): the screen shows it neutrally. */
        fun of(code: String): AbsenceKind? = entries.firstOrNull { it.name == code }
    }
}

/**
 * The rules of an absence (android/SPEC inv. 49), the same limits the server checks (`absenceProblem`, server
 * inv. 92): a record the server would refuse is never queued.
 */
object AbsenceRules {
    /** From the first to the last day, both counted. */
    const val SPAN_MAX_DAYS = 366
    const val PART_MIN = 15
    const val PART_MAX = 600

    /** Letters, digits and hyphens only: there is no room for a diagnosis. */
    private val PROTOCOL = Regex("^[A-Za-z0-9-]{4,30}$")
    private val CLOCK = Regex("^(\\d{1,2}):([0-5]\\d)$")
    private val DECIMAL = Regex("^(\\d{1,2})(?:[.,](\\d{1,2}))?$")

    enum class Problem { INVALID_RANGE, MINUTES_NOT_ALLOWED, PROTOCOL_NOT_ALLOWED, INVALID_PROTOCOL }

    /** What is wrong with the record; null — nothing. */
    fun problem(kind: AbsenceKind, from: LocalDate, to: LocalDate, minutes: Int?, protocol: String?): Problem? {
        val span = ChronoUnit.DAYS.between(from, to)
        if (span < 0 || span >= SPAN_MAX_DAYS) return Problem.INVALID_RANGE
        if (minutes != null && (span != 0L || kind.notice || minutes !in PART_MIN..PART_MAX)) return Problem.MINUTES_NOT_ALLOWED
        if (protocol != null) {
            if (!kind.notice) return Problem.PROTOCOL_NOT_ALLOWED
            if (!PROTOCOL.matches(protocol)) return Problem.INVALID_PROTOCOL
        }
        return null
    }

    /** The reminder above a notice: only a reminder, the notice is sent whenever it is sent (android/SPEC inv. 49). */
    enum class NoticeReminder { SICKNESS_LOGISTICA, INJURY, GENERIC }

    /**
     * An injury at work is told to the company at once, whatever the contract (art. 52 DPR 1124/1965). The 4 hours
     * before the shift for a sickness are CCNL Logistica's (art. 63): under another contract, or when an older
     * server does not say which, only the general reminder.
     */
    fun noticeReminder(kind: AbsenceKind, logistica: Boolean): NoticeReminder = when {
        kind == AbsenceKind.INFORTUNIO -> NoticeReminder.INJURY
        kind == AbsenceKind.MALATTIA && logistica -> NoticeReminder.SICKNESS_LOGISTICA
        else -> NoticeReminder.GENERIC
    }

    /** „1,5“, „1.5“ or „1:30“ hours → minutes 15–600, like the office's form; anything else is null. */
    fun partMinutes(text: String): Int? {
        val s = text.trim()
        val clock = CLOCK.matchEntire(s)
        val decimal = DECIMAL.matchEntire(s)
        val minutes = when {
            clock != null -> clock.groupValues[1].toInt() * 60 + clock.groupValues[2].toInt()
            decimal != null -> Math.round("${decimal.groupValues[1]}.${decimal.groupValues[2].ifEmpty { "0" }}".toDouble() * 60).toInt()
            else -> return null
        }
        return minutes.takeIf { it in PART_MIN..PART_MAX }
    }
}

/**
 * „Dal“ and „Al“ moved a day at a time: from [BACK_DAYS] days ago to [AHEAD_DAYS] ahead; the end never before the
 * start, and never more than [AbsenceRules.SPAN_MAX_DAYS] days in all — a moved start takes the end along.
 */
data class AbsenceSpan(val from: LocalDate, val to: LocalDate) {
    val oneDay: Boolean get() = from == to

    fun moveFrom(days: Long, today: LocalDate): AbsenceSpan {
        val start = from.plusDays(days).clamp(today.minusDays(BACK_DAYS), today.plusDays(AHEAD_DAYS))
        val end = to.clamp(start, start.plusDays(AbsenceRules.SPAN_MAX_DAYS - 1L))
        return AbsenceSpan(start, end)
    }

    fun moveTo(days: Long, today: LocalDate): AbsenceSpan {
        val ahead = today.plusDays(AHEAD_DAYS)
        val longest = from.plusDays(AbsenceRules.SPAN_MAX_DAYS - 1L)
        return copy(to = to.plusDays(days).clamp(from, if (ahead.isBefore(longest)) ahead else longest))
    }

    companion object {
        const val BACK_DAYS = 60L
        const val AHEAD_DAYS = 366L

        fun of(today: LocalDate) = AbsenceSpan(today, today)

        /** `coerceIn` would widen a LocalDate to ChronoLocalDate. */
        private fun LocalDate.clamp(low: LocalDate, high: LocalDate): LocalDate = when {
            isBefore(low) -> low
            isAfter(high) -> high
            else -> this
        }
    }
}
