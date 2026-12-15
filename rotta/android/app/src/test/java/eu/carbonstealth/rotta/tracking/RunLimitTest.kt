package eu.carbonstealth.rotta.tracking

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The longest run (android/SPEC inv. 19) counts from when the run began, not from when this process started the
 * service: „Riprendi“ after the app was killed must not give another 14 hours.
 */
class RunLimitTest {
    private val hour = 3_600_000L

    @Test fun `the limit counts from the start of the run across a restart of the service`() {
        // The service restarted 1 h ago, but the run began 14 h 1 min ago.
        assertTrue(RunLimit.exceeded(elapsedInService = hour, startedAt = 0, now = 14 * hour + 60_000, maxHours = 14))
    }

    @Test fun `the monotonic clock still ends a run when the phone clock was set back`() {
        assertTrue(RunLimit.exceeded(elapsedInService = 14 * hour + 1, startedAt = 10 * hour, now = 11 * hour, maxHours = 14))
    }

    @Test fun `a run within the limit goes on`() {
        assertFalse(RunLimit.exceeded(elapsedInService = 2 * hour, startedAt = 0, now = 13 * hour, maxHours = 14))
        assertFalse("no session read yet", RunLimit.exceeded(elapsedInService = 2 * hour, startedAt = null, now = 99 * hour, maxHours = 14))
    }
}
