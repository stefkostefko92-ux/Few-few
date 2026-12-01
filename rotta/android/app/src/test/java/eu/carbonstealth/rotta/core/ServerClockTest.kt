package eu.carbonstealth.rotta.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** android/SPEC inv. 19a: phone times are corrected by the offset to the server clock. */
class ServerClockTest {
    @Test fun `offset comes from the Date header at the middle of the round trip`() {
        val clock = ServerClock()
        clock.observe(serverDateMs = 1_000_000L, sentAtMs = 699_000L, receivedAtMs = 701_000L)
        assertEquals(300_000L, clock.offsetMs)
        assertEquals(1_300_000L, clock.correct(1_000_000L))
        assertTrue(clock.isWrong)
    }

    @Test fun `small differences are not worth a warning`() {
        val clock = ServerClock()
        clock.observe(serverDateMs = 1_000_000L, sentAtMs = 999_000L, receivedAtMs = 1_001_000L)
        assertFalse(clock.isWrong)
    }

    @Test fun `slow round trips are ignored`() {
        val clock = ServerClock()
        clock.observe(serverDateMs = 9_000_000L, sentAtMs = 0L, receivedAtMs = 60_000L)
        assertEquals(0L, clock.offsetMs)
    }
}
