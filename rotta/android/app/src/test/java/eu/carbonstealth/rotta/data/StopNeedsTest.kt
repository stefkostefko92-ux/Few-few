package eu.carbonstealth.rotta.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** „Caratteristiche“ (server inv. 86): the closed list in the server's order; an unknown name is not shown as another. */
class StopNeedsTest {
    @Test fun `an unknown code from a newer server is dropped and known ones keep the list order`() {
        assertEquals(listOf(StopNeed.TAIL_LIFT, StopNeed.CRANE), StopNeeds.decode("CRANE,LIFT_GATE,TAIL_LIFT"))
    }

    @Test fun `a code listed twice counts once and blank input gives nothing`() {
        assertEquals(listOf(StopNeed.CRANE), StopNeeds.of(listOf("CRANE", "CRANE")))
        assertTrue(StopNeeds.decode("").isEmpty())
        assertTrue(StopNeeds.decode(",,").isEmpty())
    }

    @Test fun `encode then decode keeps only known needs in order`() {
        val stored = StopNeeds.encode(listOf("REFRIGERATED", "WINCH", "PALLET_JACK"))
        assertEquals("PALLET_JACK,REFRIGERATED", stored)
        assertEquals(listOf(StopNeed.PALLET_JACK, StopNeed.REFRIGERATED), StopNeeds.decode(stored))
    }
}
