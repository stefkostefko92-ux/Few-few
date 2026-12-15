package eu.carbonstealth.rotta.tracking

/**
 * The longest run (android/SPEC inv. 19): the monotonic time since the service started, or the server-corrected time
 * since the run began, whichever is longer. The second one survives a restart of the process („Riprendi“); the first
 * one survives a phone clock set back.
 */
object RunLimit {
    fun exceeded(elapsedInService: Long, startedAt: Long?, now: Long, maxHours: Int): Boolean {
        val maxMs = maxHours * 3_600_000L
        val sinceStart = startedAt?.let { now - it } ?: 0L
        return maxOf(elapsedInService, sinceStart) > maxMs
    }
}
