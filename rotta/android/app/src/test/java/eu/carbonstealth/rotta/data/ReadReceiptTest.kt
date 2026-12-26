package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Fixtures.Companion.stopJson
import eu.carbonstealth.rotta.data.Fixtures.Companion.tripsJson
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.ReadReceiptsDto
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * „Letta“ on the phone (server inv. 86): only when the company turned it on, once per version, never a time,
 * never counted as the driver's own action.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class ReadReceiptTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private suspend fun pull(vararg stops: String) {
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(*stops)))
        f.trips.pull()
    }

    private suspend fun stop(id: String) = f.trips.stops("T1").first().single { it.id == id }

    /** What the profile says when the company turned „Letta“ on (or off with null). */
    private fun readReceipts(on: Boolean) =
        f.state.setProfile(ProfileDto(active = false, readReceipts = if (on) ReadReceiptsDto("2026-12-01") else null))

    private fun profileJson(on: Boolean): String {
        val reads = if (on) ""","readReceipts":{"noticeDate":"2026-12-01"}""" else ""
        return """{"profile":{"active":false$reads},"session":{"open":false}}"""
    }

    private fun sentOps() = f.server.sent("POST /sync").flatMap { req ->
        Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("ops").jsonArray.map { it.jsonObject }
    }

    private fun versioned(id: String, seq: Int, version: Int, readVersion: Int? = null) =
        stopJson(id, seq).replace(
            "\"status\":\"PENDING\"",
            "\"status\":\"PENDING\",\"version\":$version" + (readVersion?.let { ",\"readVersion\":$it" } ?: ""),
        )

    @Test fun `with read receipts off nothing is queued`() = runTest {
        pull(versioned("S1", 1, 1))
        assertFalse(f.actions.markRead(stop("S1"), enabled = false))
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `one read per version, a new version reads again, and it is not the driver's own action`() = runTest {
        pull(versioned("S1", 1, 1))
        assertTrue(f.actions.markRead(stop("S1"), enabled = true))
        assertFalse("the same version is not queued twice", f.actions.markRead(stop("S1"), enabled = true))
        assertTrue(stop("S1").readCurrent)
        assertEquals(1, f.db.outbox().pending().size)
        assertEquals("a read is not a pending action of the driver", 0, f.db.outbox().pendingCount())

        pull(versioned("S1", 1, 2))
        assertFalse(stop("S1").readCurrent)
        assertTrue(f.actions.markRead(stop("S1"), enabled = true))
        assertEquals(listOf(1, 2), f.db.outbox().pending().map { it.version })
    }

    @Test fun `a version the server already has as read, or a closed stop, is not sent`() = runTest {
        pull(versioned("S1", 1, 3, readVersion = 3), versioned("S2", 2, 0))
        assertTrue(stop("S1").readCurrent)
        assertFalse(f.actions.markRead(stop("S1"), enabled = true))
        f.actions.closeStop("S2", Outcome.DONE, null, null)
        assertFalse(f.actions.markRead(stop("S2"), enabled = true))
        assertTrue(f.db.outbox().pending().none { it.type == STOP_READ })
    }

    @Test fun `STOP_READ goes out with the version only and the profile says whether it is on`() = runTest {
        f.identify()
        pull(versioned("S1", 1, 4))
        readReceipts(on = true)
        f.actions.markRead(stop("S1"), enabled = true)
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(versioned("S1", 1, 4, readVersion = 4))))
        f.server.always("GET /tracking/me", json(200, profileJson(on = true)))
        assertEquals(SyncEngine.Result.Done, f.sync.run())
        val op = sentOps().single()
        assertEquals("STOP_READ", op.getValue("type").jsonPrimitive.content)
        assertEquals(setOf("type", "opId", "stopId", "version"), op.keys)
        assertEquals("4", op.getValue("version").jsonPrimitive.content)
        assertEquals("2026-12-01", f.state.profile.value?.readReceipts?.noticeDate)
    }

    @Test fun `an applied read leaves the queue and the stop is read without a new pull`() = runTest {
        f.identify()
        readReceipts(on = true)
        pull(versioned("S1", 1, 5))
        assertTrue(f.actions.markRead(stop("S1"), enabled = true))
        val opId = f.db.outbox().pending().single().opId
        f.server.on(
            "POST /sync",
            json(200, """{"results":[{"opId":"$opId","status":"APPLIED","stop":{"id":"S1","status":"PENDING","version":5}}]}"""),
        )
        // The pull fails: only the answer to the read may mark the stop.
        f.server.always("GET /trips", json(503, "{}"))
        f.server.always("GET /tracking/me", json(200, profileJson(on = true)))
        f.sync.run()
        assertTrue(f.db.outbox().pending().isEmpty())
        assertEquals(5, stop("S1").readVersion)
        assertTrue(stop("S1").readCurrent)
    }

    @Test fun `markRead never lowers the read version`() = runTest {
        pull(versioned("S1", 1, 3))
        f.db.trips().markRead("S1", 2)
        f.db.trips().markRead("S1", 1)
        assertEquals(2, stop("S1").readVersion)
    }

    @Test fun `a read queued before the company turned it off is not sent`() = runTest {
        f.identify()
        readReceipts(on = true)
        pull(versioned("S1", 1, 6))
        assertTrue(f.actions.markRead(stop("S1"), enabled = true))
        readReceipts(on = false)
        f.server.always("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(versioned("S1", 1, 6))))
        f.server.always("GET /tracking/me", json(200, profileJson(on = false)))
        f.sync.run()
        assertTrue("nothing about the read leaves the phone", sentOps().none { it.getValue("type").jsonPrimitive.content == STOP_READ })
        assertTrue(f.db.outbox().pending().isEmpty())
        assertFalse(stop("S1").readCurrent)
    }
}
