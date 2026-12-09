package eu.carbonstealth.rotta.core

import java.time.Instant
import java.time.YearMonth

/** The four punches of a shift; [code] is what the server writes and reads. */
enum class ShiftKind(val code: String) {
    START("START"),
    BREAK_START("BREAK_START"),
    BREAK_END("BREAK_END"),
    END("END"),
    ;

    companion object {
        fun of(code: String?): ShiftKind? = entries.firstOrNull { it.code == code }
    }
}

/**
 * The order of the punches (android/SPEC inv. 48), the same the server keeps and, on a wrong order, answers
 * `CONFLICT` to: no shift → START; after START or BREAK_END → BREAK_START or END; after BREAK_START → BREAK_END;
 * after END → START.
 */
object ShiftRules {
    /**
     * The punches the driver may make now. The last one counts — the last still in the queue, else the server's
     * [lastServerKind]. A kind this version does not know (a newer server) offers nothing: no guess, and the office
     * can still correct the day.
     */
    fun next(lastServerKind: String?, pendingKinds: List<String>): List<ShiftKind> {
        val last = pendingKinds.lastOrNull() ?: lastServerKind ?: return listOf(ShiftKind.START)
        return when (ShiftKind.of(last)) {
            ShiftKind.START, ShiftKind.BREAK_END -> listOf(ShiftKind.BREAK_START, ShiftKind.END)
            ShiftKind.BREAK_START -> listOf(ShiftKind.BREAK_END)
            ShiftKind.END -> listOf(ShiftKind.START)
            null -> emptyList()
        }
    }

    /**
     * The reminder on „Fermate“: a trip under way, nothing punched today (nothing queued either), and the last punch
     * is not an open shift — one from yesterday that was never ended is the driver's, or the office's, to settle.
     */
    fun reminderDue(tripUnderWay: Boolean, todayPunches: Int, lastServerKind: String?, pendingKinds: List<String>): Boolean =
        tripUnderWay && todayPunches == 0 && pendingKinds.isEmpty() && (lastServerKind == null || lastServerKind == ShiftKind.END.code)
}

/** The months of the payroll are the company's days: Rome (server inv. 91). */
object HoursMonths {
    fun at(ms: Long): YearMonth = YearMonth.from(Instant.ofEpochMilli(ms).atZone(Times.ROME))

    /** The punch at [iso] is of the same day in Rome as [nowMs]; an unreadable time never is. */
    fun sameDay(iso: String?, nowMs: Long): Boolean {
        val at = Times.parse(iso) ?: return false
        return Instant.ofEpochMilli(at).atZone(Times.ROME).toLocalDate() == Instant.ofEpochMilli(nowMs).atZone(Times.ROME).toLocalDate()
    }

    /** `YYYY-MM`, or null for anything else (a server value is never trusted into an address). */
    fun parse(text: String): YearMonth? = if (Regex("""\d{4}-(0[1-9]|1[0-2])""").matches(text)) YearMonth.parse(text) else null
}

/** `7:05` for 425 minutes; a negative or absurd value from the server is clamped, never a crash. */
fun hoursMinutes(min: Int): String {
    val m = min.coerceIn(0, 100_000)
    return "${m / 60}:${"%02d".format(m % 60)}"
}
