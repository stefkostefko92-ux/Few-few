package eu.carbonstealth.rotta.tracking

import eu.carbonstealth.rotta.data.Fixtures
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The trip run on the phone (android/SPEC inv. 11–19) against a scripted server. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class TrackingRepositoryTest {
    private val f = Fixtures()
    private val t0 = System.currentTimeMillis()
    private val past = java.time.Instant.ofEpochMilli(t0 - 1_000).toString()

    @Before fun auth() = f.server.always("POST /token/refresh", json(200, PAIR))

    @After fun close() = f.close()

    private suspend fun started(): String {
        f.activeProfile(samplingSeconds = 300)
        return (f.tracking.begin("T1") as TrackingRepository.Begin.Started).localId
    }

    /** The server confirms the START (and any commands waiting): from now on fixes are kept. */
    private suspend fun confirmed(): String {
        val id = started()
        f.server.on("POST /tracking/start", json(200, """{"sessionId":"S-1","startedAt":"$past"}"""))
        assertEquals(TrackingRepository.Uplink.Done, f.tracking.uplink())
        return id
    }

    @Test fun `no legal basis, no tracking`() = runTest {
        assertEquals(TrackingRepository.Begin.NotAuthorized, f.tracking.begin("T1"))
        assertNull(f.tracking.currentSession())
    }

    @Test fun `a fix before the server confirmed the start is not kept and does not use up the interval`() = runTest {
        val id = started()
        assertFalse("START not confirmed yet", f.tracking.record(id, t0, 44.5, 11.3, 10f))
        assertFalse(f.tracking.wantsFix(id))
        f.server.on("POST /tracking/start", json(200, """{"sessionId":"S-1","startedAt":"$past"}"""))
        f.tracking.uplink()
        assertTrue("due at once after the confirmation", f.tracking.wantsFix(id))
        assertTrue(f.tracking.record(id, t0 + 1_000, 44.5, 11.3, 10f))
    }

    @Test fun `a fix just before the server's start is stamped at it, an older one is dropped`() = runTest {
        f.activeProfile(samplingSeconds = 300)
        val id = (f.tracking.begin("T1") as TrackingRepository.Begin.Started).localId
        val serverStart = t0 + 10_000
        f.server.on("POST /tracking/start", json(200, """{"sessionId":"S-1","startedAt":"${java.time.Instant.ofEpochMilli(serverStart)}"}"""))
        f.tracking.uplink()
        assertFalse("well before the start: refused anyway", f.tracking.record(id, serverStart - 5_000, 44.5, 11.3, 10f))
        assertTrue("half a second early: the clock's error", f.tracking.record(id, serverStart - 500, 44.5, 11.3, 10f))
        assertEquals(serverStart + 1, f.db.track().head(1).single().recordedAt)
    }

    @Test fun `the run is timed from the server's start, never from a phone clock that is off`() = runTest {
        f.activeProfile(samplingSeconds = 300)
        val id = (f.tracking.begin("T1") as TrackingRepository.Begin.Started).localId
        assertNull("not confirmed: the phone's own start may be hours off", f.tracking.serverStartedAt(id))
        val serverStart = t0 - 3 * 3_600_000L
        f.server.on("POST /tracking/start", json(200, """{"sessionId":"S-1","startedAt":"${java.time.Instant.ofEpochMilli(serverStart)}"}"""))
        assertEquals(TrackingRepository.Uplink.Done, f.tracking.uplink())
        assertEquals(serverStart, f.tracking.serverStartedAt(id))
    }

    @Test fun `fixes are kept only at the profile pace, rounded, and never while paused`() = runTest {
        val id = confirmed()
        assertTrue(f.tracking.record(id, t0, 44.4948871, 11.3426163, 14f))
        assertFalse("too dense", f.tracking.record(id, t0 + 299_000, 44.5, 11.3, 5f))
        assertTrue(f.tracking.record(id, t0 + 300_000, 44.5, 11.3, 5f))
        f.tracking.pause(id)
        assertFalse("paused", f.tracking.record(id, t0 + 900_000, 44.6, 11.4, 5f))
        f.tracking.resume(id)
        assertFalse("RESUME not confirmed yet", f.tracking.record(id, t0 + 1_200_000, 44.6, 11.4, 5f))
        assertEquals(listOf("POSITION", "POSITION", "BREAK", "RESUME"), f.db.track().head(100).map { it.kind })
        f.server.on("POST /positions", json(200, """{"accepted":2,"rejected":[]}"""))
        f.server.on("POST /tracking/break", json(200, """{"ok":true}"""))
        f.server.on("POST /tracking/resume", json(200, """{"ok":true}"""))
        val sent = f.db.track().head(100)
        assertEquals(44.4949, sent[0].lat!!, 0.0)
        assertEquals(10, sent[0].accuracyM)
        f.tracking.uplink()
        assertTrue(f.tracking.record(id, t0 + 1_260_000, 44.6, 11.4, 5f))
    }

    @Test fun `the queue leaves in order with the server session id`() = runTest {
        val id = confirmed()
        f.tracking.record(id, t0, 44.5, 11.3, 10f)
        f.tracking.record(id, t0 + 300_000, 44.6, 11.3, 10f)
        f.tracking.pause(id)
        f.tracking.record(id, t0 + 600_000, 44.7, 11.3, 10f)
        f.server.on("POST /positions", json(200, """{"accepted":2,"rejected":[]}"""))
        f.server.on("POST /tracking/break", json(200, """{"ok":true}"""))
        assertEquals(TrackingRepository.Uplink.Done, f.tracking.uplink())
        val order = f.server.requests.map { "${it.method} ${it.url.encodedPath.removePrefix("/api/driver/v1")}" }.filter { !it.contains("refresh") }
        assertEquals(listOf("POST /tracking/start", "POST /positions", "POST /tracking/break"), order)
        assertTrue(f.server.sent("POST /positions").single().body!!.utf8().contains("\"sessionId\":\"S-1\""))
        assertTrue(f.server.sent("POST /tracking/break").single().body!!.utf8().contains("\"sessionId\":\"S-1\""))
        assertEquals(0, f.db.track().count())
    }

    @Test fun `offline keeps everything for later`() = runTest {
        val id = started()
        f.tracking.pause(id)
        f.server.on("POST /tracking/start", json(503, "{}"))
        assertEquals(TrackingRepository.Uplink.RetryLater, f.tracking.uplink())
        assertEquals(listOf("START", "BREAK"), f.db.track().head(10).map { it.kind })
    }

    @Test fun `NO_SESSION drops that run and carries on`() = runTest {
        val id = confirmed()
        assertTrue(f.tracking.record(id, t0, 44.5, 11.3, 10f))
        f.server.on("POST /positions", json(409, """{"error":"NO_SESSION"}"""))
        assertEquals(TrackingRepository.Uplink.Done, f.tracking.uplink())
        assertEquals(0, f.db.track().count())
        assertNull("the run is closed and purged", f.tracking.currentSession())
        assertTrue(f.db.track().session(id).let { it == null || it.state == TrackSessionEntity.ENDED })
    }

    @Test fun `tracking switched off by the company wipes the queue and stops`() = runTest {
        val id = started()
        f.tracking.pause(id)
        f.server.on("POST /tracking/start", json(409, """{"error":"TRACKING_NOT_AUTHORIZED"}"""))
        assertEquals(TrackingRepository.Uplink.NotAuthorized, f.tracking.uplink())
        assertEquals(0, f.db.track().count())
        assertNull(f.tracking.currentSession())
    }

    @Test fun `at most 5000 positions wait on the phone, the oldest go first`() = runTest {
        f.activeProfile(samplingSeconds = 120)
        val id = (f.tracking.begin("T1") as TrackingRepository.Begin.Started).localId
        f.server.on("POST /tracking/start", json(200, """{"sessionId":"S-1","startedAt":"$past"}"""))
        f.tracking.uplink()
        repeat(TrackingRepository.MAX_PENDING + 3) { i -> f.tracking.record(id, t0 + i * 120_000L, 44.5, 11.3, 10f) }
        assertEquals(TrackingRepository.MAX_PENDING, f.db.track().positionCount())
        val firstPosition = f.db.track().head(1).single()
        assertEquals(t0 + 3 * 120_000L, firstPosition.recordedAt)
    }

    @Test fun `a new trip closes the previous run first`() = runTest {
        val first = started()
        val second = (f.tracking.begin("T2") as TrackingRepository.Begin.Started).localId
        assertTrue(first != second)
        assertEquals(TrackSessionEntity.ENDED, f.db.track().session(first)?.state)
        assertEquals(listOf("START", "STOP", "START"), f.db.track().head(10).map { it.kind })
    }
}
