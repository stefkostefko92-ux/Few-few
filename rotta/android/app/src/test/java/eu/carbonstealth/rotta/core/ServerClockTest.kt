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
        assertEquals(300_500L, clock.offsetMs)
        assertEquals(1_300_500L, clock.correct(1_000_000L))
        assertTrue(clock.isWrong)
    }

    @Test fun `the fraction of a second the header drops is split, not lost`() {
        val clock = ServerClock()
        // Same clocks on both sides; the header says 12:00:00 for a moment that was 12:00:00.7.
        clock.observe(serverDateMs = 43_200_000L, sentAtMs = 43_200_600L, receivedAtMs = 43_200_800L)
        assertTrue("within half a second", kotlin.math.abs(clock.offsetMs) <= 500L)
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
