package eu.carbonstealth.rotta.core

/** The phone-side checks for a new password; the server checks again (server SPEC inv. 4, 43). */
object PasswordRules {
    const val MIN = 12
    const val MAX = 256

    enum class Problem { CURRENT_MISSING, TOO_SHORT, TOO_LONG, MISMATCH, SAME }

    /** Nothing is trimmed: spaces are part of the password on the server too. */
    fun check(current: String, new: String, confirm: String): Set<Problem> = buildSet {
        if (current.isEmpty()) add(Problem.CURRENT_MISSING)
        if (new.length < MIN) add(Problem.TOO_SHORT)
        if (new.length > MAX) add(Problem.TOO_LONG)
        if (new != confirm) add(Problem.MISMATCH)
        if (current.isNotEmpty() && new == current) add(Problem.SAME)
    }
}
