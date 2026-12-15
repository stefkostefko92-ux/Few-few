package eu.carbonstealth.rotta.ui

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** „Letta“ on the phone (android/SPEC inv. 47): this version is read when the server or the queue has it. */
class StopViewReadTest {
    private val stop = Samples.stops[1]

    @Test fun `read current when the server or the queue has this version or a newer one`() {
        assertTrue(stop.copy(version = 2, readVersion = 2).readCurrent)
        assertTrue(stop.copy(version = 2, pendingReadVersion = 2).readCurrent)
        assertTrue(stop.copy(version = 2, readVersion = 1, pendingReadVersion = 3).readCurrent)
    }

    @Test fun `not read current when both are older or missing`() {
        assertFalse(stop.copy(version = 2, readVersion = 1).readCurrent)
        assertFalse(stop.copy(version = 0, readVersion = null, pendingReadVersion = null).readCurrent)
        assertFalse(stop.copy(version = 2, readVersion = null, pendingReadVersion = 1).readCurrent)
    }
}
