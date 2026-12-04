package eu.carbonstealth.rotta.push

import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.ChatRepository
import eu.carbonstealth.rotta.data.DeviceSession
import eu.carbonstealth.rotta.data.Fixtures
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Identity
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The phone's push id (Firebase Installation ID) reaches the server once per device and id, best effort; the
 * registration is asked only for a signed-in driver (android/SPEC inv. 35).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class PushTokenTest {
    private val f = Fixtures()
    private val channel = FakeChannel(f.state)

    private fun engine(push: PushChannel?) =
        SyncEngine(f.db, f.api, f.trips, f.proofs, f.tracking, f.state, f.clock, ChatRepository(f.db, f.api, f.clock, f.state), push = push)

    @Before fun scripted() {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
    }

    @After fun close() = f.close()

    @Test fun `the id is sent once, and again only when it changes`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        val sync = engine(channel)
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(listOf("""{"token":"$FID_A"}"""), f.server.sent("POST /push-token").map { it.body!!.utf8() })

        f.state.setPushId(FID_B) // onRegistered after the id rotated
        sync.run()
        assertEquals(2, f.server.sent("POST /push-token").size)
    }

    @Test fun `when the server lost the id it is sent again in the same round`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        val sync = engine(channel)
        sync.run()
        assertEquals(1, f.server.sent("POST /push-token").size)

        // An hour later the server dropped the id after an error from FCM (server inv. 87).
        f.state.markPushAsked(System.currentTimeMillis() - 2 * HOUR)
        f.server.on("GET /tracking/me", me(registered = false))
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(2, f.server.sent("POST /push-token").size)
        assertEquals("registration asked again: the old id may be dead", 2, channel.registered)

        f.server.on("GET /tracking/me", me(registered = true))
        sync.run()
        assertEquals(2, f.server.sent("POST /push-token").size)
    }

    @Test fun `a server that keeps dropping the id is re-registered at most once an hour`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        val sync = engine(channel)
        sync.run()
        f.state.markPushAsked(System.currentTimeMillis() - 2 * HOUR)
        f.server.on("GET /tracking/me", me(registered = false), me(registered = false))
        sync.run()
        sync.run()
        assertEquals(3, f.server.sent("POST /push-token").size)
        assertEquals(2, channel.registered)
    }

    @Test fun `registration is asked at most once a day`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        val sync = engine(channel)
        sync.run()
        sync.run()
        assertEquals(1, channel.registered)
    }

    @Test fun `a new device on the same phone sends the same id again`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        val sync = engine(channel)
        sync.run()
        f.state.setIdentity(Identity("drv-1", "Mario Rossi", "Trasporti Esempio", "dev-2"))
        sync.run()
        assertEquals(2, f.server.sent("POST /push-token").size)
    }

    @Test fun `a failed send is tried on the next round and never fails the round`() = runTest {
        f.server.on("POST /push-token", json(503, """{"error":"UNAVAILABLE"}"""), json(200, """{"ok":true}"""))
        val sync = engine(channel)
        assertEquals(SyncEngine.Result.Done, sync.run())
        sync.run()
        sync.run()
        assertEquals(2, f.server.sent("POST /push-token").size)
    }

    @Test fun `without the server's Firebase details the registration waits for them, then starts at once`() = runTest {
        f.server.always("POST /push-token", json(200, """{"ok":true}"""))
        channel.ready = false
        val sync = engine(channel)
        sync.run()
        sync.run()
        assertEquals("asked each round, but nothing started", 2, channel.asked)
        channel.ready = true // the owner saved Firebase in the master panel
        sync.run()
        assertEquals(1, channel.registered)
        assertEquals(1, f.server.sent("POST /push-token").size)
        sync.run()
        assertEquals(1, channel.registered)
    }

    @Test fun `without Firebase in the build, or in the demo, nothing is registered or sent`() = runTest {
        engine(null).run()
        f.state.setDemo(true)
        engine(channel).run()
        assertEquals(0, f.server.sent("POST /push-token").size)
        assertEquals(0, channel.registered)
    }

    @Test fun `sign-out unregisters and forgets the id on the phone`() = runTest {
        f.server.always("POST /logout", json(200, """{"ok":true}"""))
        f.state.setPushId(FID_A)
        val device = DeviceSession(f.db, f.api, f.api.auth, f.state, f.proofs, f.tracking, stopTracking = {}, forgetPush = channel::forget)
        assertEquals(true, device.logout())
        assertEquals(1, channel.forgotten)
        assertNull(f.state.pushId)
    }

    private fun me(registered: Boolean) =
        json(200, """{"profile":{"active":false},"session":{"open":false},"pushRegistered":$registered}""")

    /** Stands for Firebase: register() ends in onRegistered(fid), which the service writes to AppState. */
    private class FakeChannel(private val state: AppState) : PushChannel {
        var registered = 0
        var asked = 0
        var forgotten = 0
        var ready = true
        override fun register(): Boolean {
            asked++
            if (!ready) return false
            registered++
            state.setPushId(FID_A)
            return true
        }
        override fun forget() {
            forgotten++
        }
    }

    private companion object {
        const val FID_A = "cX9f2kQ1TeyW8bVd0aB3zA"
        const val FID_B = "dY0g3lR2UfzX9cWe1bC4aB"
        const val HOUR = 3_600_000L
    }
}
