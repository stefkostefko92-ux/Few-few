package eu.carbonstealth.rotta.notify

import eu.carbonstealth.rotta.data.ChatRepository
import eu.carbonstealth.rotta.data.Fixtures
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Fixtures.Companion.stopJson
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate

/** A sync round tells the driver about office messages and trips — once; on screen only a new trip (inv. 34). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class NotifySyncTest {
    private val f = Fixtures()
    private val posted = mutableListOf<Notice>()
    private val sync = SyncEngine(f.db, f.api, f.trips, f.proofs, f.tracking, f.state, f.clock, ChatRepository(f.db, f.api, f.clock, f.state)) {
        posted += it
    }
    private val today = LocalDate.now().toString()

    @After fun close() {
        AppVisibility.foreground = false
        f.close()
    }

    private fun trips(vararg t: Pair<String, Int>) = json(
        200,
        """{"trips":[${t.joinToString(",") { (id, v) ->
            """{"id":"$id","date":"${today}T00:00:00.000Z","status":"PLANNED","version":$v,"vehicle":{"plate":"FX391EY"},"stops":[${stopJson("S$id", 1).replace("\"T1\"", "\"$id\"")}]}"""
        }}]}""",
    )

    @Test fun `the first sync is history and not news, later a message, a new and a changed trip, nothing twice`() = runTest {
        f.identify()
        AppVisibility.foreground = false
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.on("GET /trips", trips("T1" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[{"id":"m0","body":"Benvenuto","fromDriver":false,"createdAt":"2026-12-01T07:00:00.000Z"}],"cursor":"2026-12-02T06:59:50.000Z"}"""))
        sync.run()
        assertEquals("90 days of history after sign-in are not 'new messages'", emptyList<Notice>(), posted)

        f.server.on("GET /trips", trips("T1" to 1, "T2" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[{"id":"m1","body":"Ciao Mario","fromDriver":false,"createdAt":"2026-12-02T07:00:00.000Z"}],"cursor":"2026-12-02T07:00:50.000Z"}"""))
        sync.run()
        assertEquals("2026-12-02T06:59:50.000Z", f.server.sent("GET /chat").last().url.queryParameter("after"))
        assertEquals(3, posted.size)
        assertTrue(posted.contains(Notice.Messages(1, "Ciao Mario")))
        assertTrue(posted.any { it is Notice.TripChanged && it.id == "T1" })
        assertTrue(posted.any { it is Notice.TripNew && it.id == "T2" })

        posted.clear()
        f.server.on("GET /trips", trips("T1" to 1, "T2" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[{"id":"m1","body":"Ciao Mario","fromDriver":false,"createdAt":"2026-12-02T07:00:00.000Z"}]}"""))
        sync.run()
        assertEquals("the same versions and message are not told again", emptyList<Notice>(), posted)
    }

    @Test fun `on screen, a new trip is still told, a message and a change are not`() = runTest {
        f.identify()
        AppVisibility.foreground = true
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.on("GET /trips", trips("T1" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[],"cursor":"2026-12-02T06:59:50.000Z"}"""))
        sync.run()
        f.server.on("GET /trips", trips("T1" to 1, "T2" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[{"id":"m1","body":"Ciao Mario","fromDriver":false,"createdAt":"2026-12-02T07:00:00.000Z"}],"cursor":"2026-12-02T07:00:50.000Z"}"""))
        sync.run()
        assertEquals(1, posted.size)
        assertTrue(posted.single() is Notice.TripNew && (posted.single() as Notice.TripNew).id == "T2")
    }

    @Test fun `on screen, the first sync tells nothing`() = runTest {
        f.identify()
        AppVisibility.foreground = true
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.on("GET /trips", trips("T1" to 0))
        f.server.on("GET /chat", json(200, """{"messages":[{"id":"m9","body":"Ehi","fromDriver":false,"createdAt":"2026-12-02T07:00:00.000Z"}]}"""))
        sync.run()
        assertEquals(emptyList<Notice>(), posted)
    }
}
