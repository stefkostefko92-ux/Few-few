package eu.carbonstealth.rotta.tracking

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** android/SPEC inv. 16: the phone keeps only what the server would keep, at the profile's pace. */
class LocationMinimizerTest {
    @Test fun `coordinates are rounded to four decimals like the server`() {
        val s = LocationMinimizer.minimize(1_000L, 44.4948871, 11.3426163, 14f)
        assertEquals(44.4949, s.lat, 0.0)
        assertEquals(11.3426, s.lng, 0.0)
    }

    @Test fun `accuracy is rounded to ten metres, at least ten`() {
        assertEquals(10, LocationMinimizer.minimize(0, 0.0, 0.0, 3f).accuracyM)
        assertEquals(20, LocationMinimizer.minimize(0, 0.0, 0.0, 17f).accuracyM)
        assertNull(LocationMinimizer.minimize(0, 0.0, 0.0, null).accuracyM)
        assertEquals(100_000, LocationMinimizer.minimize(0, 0.0, 0.0, 9e9f).accuracyM)
    }

    @Test fun `a fix denser than the sampling interval is not kept`() {
        assertTrue(LocationMinimizer.dueAfter(lastKeptAt = null, at = 5_000L, samplingSeconds = 300))
        assertFalse(LocationMinimizer.dueAfter(lastKeptAt = 0L, at = 299_999L, samplingSeconds = 300))
        assertTrue(LocationMinimizer.dueAfter(lastKeptAt = 0L, at = 300_000L, samplingSeconds = 300))
    }

    @Test fun `the sampling interval is clamped to the legal range`() {
        assertEquals(120, LocationMinimizer.clampSampling(30))
        assertEquals(900, LocationMinimizer.clampSampling(3_600))
        assertEquals(300, LocationMinimizer.clampSampling(300))
    }
}
