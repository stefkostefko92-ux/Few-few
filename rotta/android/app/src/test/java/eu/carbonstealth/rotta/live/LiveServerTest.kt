package eu.carbonstealth.rotta.live

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.DeviceSession
import eu.carbonstealth.rotta.data.Outcome
import eu.carbonstealth.rotta.data.ProofEntity
import eu.carbonstealth.rotta.data.ProofRepository
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.TripRepository
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.AuthSession
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.HttpCore
import eu.carbonstealth.rotta.net.MemoryVault
import eu.carbonstealth.rotta.sync.SyncEngine
import eu.carbonstealth.rotta.tracking.TrackingRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayOutputStream

/**
 * The app's real client against the real server (not a mock): a seeded demo company (`npm run demo:seed`).
 * Runs only when given a server and a fresh code:
 *   ./gradlew testDebugUnitTest --tests '*LiveServerTest*' -Protta.liveUrl=http://127.0.0.1:4390/ -Protta.liveCode=rotta1:…
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class LiveServerTest {
    private val url = System.getProperty("rotta.live.url").orEmpty()
    private val code = System.getProperty("rotta.live.code").orEmpty()

    @Test fun `a driver's whole day against the real server`() = runBlocking {
        assumeTrue("set -Protta.liveUrl and -Protta.liveCode", url.isNotBlank() && code.isNotBlank())
        val context: Context = ApplicationProvider.getApplicationContext<Application>()
        val db = Room.inMemoryDatabaseBuilder(context, RottaDatabase::class.java).allowMainThreadQueries().build()
        val clock = ServerClock()
        val state = AppState(context).also { it.clear() }
        val api = DriverApi(HttpCore(url.toHttpUrl(), HttpCore.client(), clock))
        val vault = MemoryVault(null)
        val auth = AuthSession(vault, onRevoked = {}) { api.refreshTokens(it) }.also { api.auth = it }
        val trips = TripRepository(db, api)
        val actions = ActionRepository(db, clock)
        val proofs = ProofRepository(context, db, clock)
        val tracking = TrackingRepository(db, api, state, clock)
        val sync = SyncEngine(db, api, trips, proofs, tracking, state, clock)
        val device = DeviceSession(db, api, auth, state, proofs, tracking, stopTracking = {})

        assertEquals("activation", DeviceSession.Activation.Ok, device.activate(code, "Robolectric"))
        assertEquals("Mario Rossi", state.identity.value?.driverName)
        assertEquals("first sync", SyncEngine.Result.Done, sync.run())
        assertTrue("profile active", state.profile.value?.active == true)
        val trip = trips.trips().first().single()
        val stops = trips.stops(trip.id).first()
        assertEquals(7, stops.size)
        val reno = stops[1]
        assertEquals("Magazzini Reno", reno.name)
        assertEquals(125_000L, reno.expectedCents)
        assertEquals("+39 051 555 0102", reno.customerPhone)
        assertEquals(12, reno.parcelsTotal)

        val barcode = db.trips().observeParcels(reno.id).first().first().barcode
        assertEquals(ActionRepository.Result.Queued, actions.scanParcel(reno.id, barcode))
        val photo = Bitmap.createBitmap(640, 480, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF4D7A99.toInt()) }
        val jpeg = ByteArrayOutputStream().also { photo.compress(Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray()
        assertTrue("photo stored", proofs.addJpeg(reno.id, "PHOTO", jpeg))
        assertEquals(ActionRepository.Result.Queued, actions.closeStop(reno.id, Outcome.DONE, "Scaricato alla rampa 3", 125_000))
        assertEquals("sync after closing", SyncEngine.Result.Done, sync.run())
        val after = trips.stops(trip.id).first().first { it.id == reno.id }
        assertEquals("DONE", after.status)
        assertEquals(1, after.parcelsScanned)
        assertEquals(ProofEntity.SENT, db.proofs().all().single().state)

        val run = tracking.begin(trip.id) as TrackingRepository.Begin.Started
        assertEquals(TrackingRepository.Uplink.Done, tracking.uplink())
        assertTrue(tracking.record(run.localId, System.currentTimeMillis(), 44.4948871, 11.3426163, 12f))
        tracking.pause(run.localId)
        tracking.resume(run.localId)
        assertEquals("positions and commands", TrackingRepository.Uplink.Done, tracking.uplink())
        val history = api.history() as ApiResult.Ok
        val mine = history.value.positions.single()
        assertEquals(44.4949, mine.lat, 0.0)
        assertEquals(10, mine.accuracyM)
        sync.run()
        assertEquals("IN_PROGRESS", trips.trips().first().single().status)
        tracking.end(run.localId)
        assertEquals(TrackingRepository.Uplink.Done, tracking.uplink())

        val before = vault.token
        val access = auth.accessToken()
        assertTrue("refresh rotates", auth.refreshAfter(access) != null && vault.token != before)
        assertEquals("the new access token works", 1, (api.trips() as ApiResult.Ok).value.trips.size)
        assertTrue("logout", device.logout())
        assertEquals(ApiResult.Unauthorized, api.trips())
        db.close()
    }
}
