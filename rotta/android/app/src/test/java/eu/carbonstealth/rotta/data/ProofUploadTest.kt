package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A proof of delivery is evidence: only an answer that says the photo itself can never be accepted (bad request,
 * too large, wrong type, unreadable) or that its stop is gone drops it. Anything that may pass later — no
 * subscription, forbidden for now, conflict, too many requests, server error — keeps the file for the next round.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class ProofUploadTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private suspend fun stateOf(id: String): String? = f.db.proofs().byId(id)?.state

    @Test fun `a photo the server can never take is dropped and the next one still goes`() = runTest {
        f.server.always("POST /token/refresh", json(200, PAIR))
        // 404 counts only with the server's own code: the stop moved to another driver or was deleted.
        val answers = listOf(400, 413, 415, 422).map { it to """{"error":"X"}""" } + (404 to """{"error":"NOT_FOUND"}""")
        for ((code, body) in answers) {
            val bad = f.proofs.addSignature("S1", byteArrayOf(1, 2, 3))
            val good = f.proofs.addSignature("S1", byteArrayOf(4, 5, 6))
            f.server.on("POST /attachments", json(code, body), json(201, """{"id":"A$code"}"""))
            assertTrue("$code", f.proofs.upload(f.api))
            assertEquals("$code", ProofEntity.REJECTED, stateOf(bad))
            assertEquals("$code", ProofEntity.SENT, stateOf(good))
        }
    }

    @Test fun `an answer that may change later keeps the photo for the next round`() = runTest {
        f.server.always("POST /token/refresh", json(200, PAIR))
        for (code in listOf(402, 403, 408, 409, 423, 429, 500, 503)) {
            val id = f.proofs.addSignature("S1", byteArrayOf(7, 8, 9))
            // OkHttp itself repeats a request once after a 408: the second answer is the one the app sees.
            val answer = json(code, """{"error":"X"}""")
            if (code == 408) f.server.on("POST /attachments", answer, answer) else f.server.on("POST /attachments", answer)
            assertFalse("$code", f.proofs.upload(f.api))
            assertEquals("$code", ProofEntity.PENDING, stateOf(id))
            assertTrue("$code: the file is still on the phone", f.proofs.fileExists(id))
            f.proofs.discard(id)
            assertNull(stateOf(id))
        }
    }

    @Test fun `every upload carries the proof id, so a repeated request does not add a second photo`() = runTest {
        f.server.always("POST /token/refresh", json(200, PAIR))
        val id = f.proofs.addSignature("S1", byteArrayOf(1, 2))
        f.server.on("POST /attachments", json(201, """{"id":"A1"}"""))
        assertTrue(f.proofs.upload(f.api))
        assertEquals(id, f.server.sent("POST /attachments").single().url.queryParameter("clientId"))
    }

    @Test fun `a not found page from a proxy during a deploy keeps the photo`() = runTest {
        f.server.always("POST /token/refresh", json(200, PAIR))
        for (code in listOf(404, 410)) {
            val id = f.proofs.addSignature("S1", byteArrayOf(7, 8, 9))
            f.server.on("POST /attachments", mockwebserver3.MockResponse.Builder().code(code).setHeader("Content-Type", "text/html").body("<html>Not Found</html>").build())
            assertFalse("$code", f.proofs.upload(f.api))
            assertEquals("$code", ProofEntity.PENDING, stateOf(id))
            assertTrue("$code: the file is still on the phone", f.proofs.fileExists(id))
            f.proofs.discard(id)
        }
    }

    @Test fun `a camera file left behind for over an hour is removed, a fresh one stays`() = runTest {
        val old = f.proofs.newCaptureFile().apply { writeBytes(byteArrayOf(1)); setLastModified(1_000_000L) }
        val fresh = f.proofs.newCaptureFile().apply { writeBytes(byteArrayOf(2)); setLastModified(1_000_000L + 3_000_000L) }
        val sig = f.proofs.addSignature("S1", byteArrayOf(3))
        f.proofs.sweepCaptures(now = 1_000_000L + 3_700_000L)
        assertFalse(old.exists())
        assertTrue(fresh.exists())
        assertTrue("stored proofs are not camera files", f.proofs.fileExists(sig))
    }
}
