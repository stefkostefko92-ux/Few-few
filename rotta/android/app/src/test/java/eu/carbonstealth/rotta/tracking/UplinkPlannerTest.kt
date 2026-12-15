package eu.carbonstealth.rotta.tracking

import eu.carbonstealth.rotta.tracking.UplinkPlanner.Step
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** android/SPEC inv. 17–19: one ordered queue for positions and session commands. */
class UplinkPlannerTest {
    private val now = 1_800_000_000_000L
    private var seq = 0L

    private fun cmd(kind: QueueKind, local: String = "L1", trip: String? = null) =
        QueueItem(seq = ++seq, localSession = local, kind = kind, tripId = trip, recordedAt = now, lat = null, lng = null, accuracyM = null)

    private fun pos(local: String = "L1", at: Long = now) =
        QueueItem(seq = ++seq, localSession = local, kind = QueueKind.POSITION, tripId = null, recordedAt = at, lat = 44.5, lng = 11.3, accuracyM = 10)

    @Test fun `empty queue has nothing to send`() {
        assertNull(UplinkPlanner.next(emptyList(), emptyMap(), now))
    }

    @Test fun `start goes first even when positions are already waiting behind it`() {
        val q = listOf(cmd(QueueKind.START, trip = "T1"), pos(), pos())
        val step = UplinkPlanner.next(q, emptyMap(), now)
        assertTrue(step is Step.Start)
        assertEquals("T1", (step as Step.Start).item.tripId)
    }

    @Test fun `positions before a command leave before it, with the server session id`() {
        val q = listOf(pos(), pos(), cmd(QueueKind.BREAK), pos())
        val step = UplinkPlanner.next(q, mapOf("L1" to "S1"), now) as Step.Positions
        assertEquals("S1", step.sessionId)
        assertEquals(listOf(1L, 2L), step.items.map { it.seq })
        val rest = q.drop(2)
        val cmdStep = UplinkPlanner.next(rest, mapOf("L1" to "S1"), now) as Step.Command
        assertEquals(QueueKind.BREAK, cmdStep.item.kind)
        assertEquals("S1", cmdStep.sessionId)
    }

    @Test fun `positions travel in batches of at most 500`() {
        val q = List(1_200) { pos() }
        val step = UplinkPlanner.next(q, mapOf("L1" to "S1"), now) as Step.Positions
        assertEquals(500, step.items.size)
    }

    @Test fun `a batch never mixes two trips`() {
        val q = listOf(pos("L1"), pos("L1"), pos("L2"))
        val step = UplinkPlanner.next(q, mapOf("L1" to "S1", "L2" to "S2"), now) as Step.Positions
        assertEquals(2, step.items.size)
    }

    @Test fun `entries of a session the server never opened are dropped`() {
        val q = listOf(pos("L9"), cmd(QueueKind.STOP, "L9"))
        val step = UplinkPlanner.next(q, emptyMap(), now) as Step.Drop
        assertEquals(listOf(1L), step.items.map { it.seq })
    }

    @Test fun `positions older than 48 hours are dropped, not sent`() {
        val q = listOf(pos(at = now - 49 * 3_600_000L), pos())
        val step = UplinkPlanner.next(q, mapOf("L1" to "S1"), now) as Step.Drop
        assertEquals(listOf(1L), step.items.map { it.seq })
    }
}
