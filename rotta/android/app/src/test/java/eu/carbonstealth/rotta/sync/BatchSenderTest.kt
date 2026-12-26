package eu.carbonstealth.rotta.sync

import eu.carbonstealth.rotta.sync.BatchSender.Answer
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** android/SPEC inv. 7–8: batches of 200 in order; a 400 is split until the bad operation stands alone. */
class BatchSenderTest {
    private data class Op(val id: Int, val bad: Boolean = false)

    @Test fun `sends in order, at most 200 per request`() = runTest {
        val sent = mutableListOf<List<Int>>()
        val ops = (1..450).map { Op(it) }
        val out = BatchSender.send(ops, maxBatch = 200) { batch ->
            sent += batch.map { it.id }
            Answer.Accepted(batch.associateWith { "APPLIED" })
        }
        assertEquals(listOf(200, 200, 50), sent.map { it.size })
        assertEquals((1..450).toList(), sent.flatten())
        assertEquals(450, out.results.size)
        assertTrue(out.rejected.isEmpty())
    }

    @Test fun `a bad request is bisected and only the bad operation is rejected`() = runTest {
        val ops = (1..10).map { Op(it, bad = it == 7) }
        var requests = 0
        val out = BatchSender.send(ops, maxBatch = 200) { batch ->
            requests++
            if (batch.any { it.bad }) Answer.BadRequest else Answer.Accepted(batch.associateWith { "APPLIED" })
        }
        assertEquals(listOf(7), out.rejected.map { it.id })
        assertEquals(9, out.results.size)
        assertTrue("bisection stays logarithmic", requests <= 9)
    }

    @Test fun `network trouble stops the run and keeps the rest for later`() = runTest {
        val ops = (1..450).map { Op(it) }
        var calls = 0
        val out = BatchSender.send(ops, maxBatch = 200) { batch ->
            calls++
            if (calls == 2) Answer.Retry else Answer.Accepted(batch.associateWith { "APPLIED" })
        }
        assertEquals(200, out.results.size)
        assertTrue(out.stoppedEarly)
    }
}
