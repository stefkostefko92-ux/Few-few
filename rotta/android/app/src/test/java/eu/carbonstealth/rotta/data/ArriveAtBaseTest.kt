package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Fixtures.Companion.stopJson
import eu.carbonstealth.rotta.data.Fixtures.Companion.tripsJson
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * „Sono arrivato in sede“ (android/SPEC inv. 47, server inv. 89): the return to base closes with one tap — a
 * STOP_COMPLETE with DONE in the queue, without a note, cash or proofs; only for the return, and only once.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class ArriveAtBaseTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private suspend fun pull(vararg stops: String): List<StopView> {
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(*stops)))
        f.trips.pull()
        return f.trips.stops("T1").first()
    }

    @Test fun `one tap queues a plain STOP_COMPLETE DONE and the trip has nothing left`() = runTest {
        val stops = pull(stopJson("S1", 1, status = "DONE"), stopJson("H", 2, kind = "RETURN"))
        val home = stops.first { it.id == "H" }
        assertEquals(ActionRepository.Result.Queued, f.actions.arriveAtBase(home))
        val op = f.db.outbox().pending().single()
        assertEquals("STOP_COMPLETE", op.type)
        assertEquals("H", op.stopId)
        assertEquals("DONE", op.outcomeCode)
        assertNull(op.note)
        assertNull(op.collectedCents)
        assertEquals(0, f.db.proofs().countForStop("H"))
        assertEquals(listOf("DONE", "DONE"), f.trips.stops("T1").first().map { it.effectiveStatus })
    }

    @Test fun `a second tap does not queue it twice`() = runTest {
        val home = pull(stopJson("H", 1, kind = "RETURN")).single()
        f.actions.arriveAtBase(home)
        assertEquals(ActionRepository.Result.AlreadyClosed, f.actions.arriveAtBase(home))
        assertEquals(1, f.db.outbox().pendingCount())
    }

    @Test fun `a delivery or a pickup is never closed this way`() = runTest {
        val stops = pull(stopJson("S1", 1), stopJson("S2", 2, kind = "PICKUP"))
        for (s in stops) assertEquals(ActionRepository.Result.Invalid, f.actions.arriveAtBase(s))
        assertEquals(0, f.db.outbox().pendingCount())
    }
}
