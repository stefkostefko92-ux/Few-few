package eu.carbonstealth.rotta.demo

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.DeviceSession
import eu.carbonstealth.rotta.data.Outcome
import eu.carbonstealth.rotta.data.ProofRepository
import eu.carbonstealth.rotta.data.RottaDatabase
import eu.carbonstealth.rotta.data.StopNeed
import eu.carbonstealth.rotta.data.TripRepository
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.AuthSession
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.HttpCore
import eu.carbonstealth.rotta.net.MemoryVault
import eu.carbonstealth.rotta.sync.SyncEngine
import eu.carbonstealth.rotta.tracking.TrackingRepository
import eu.carbonstealth.rotta.ui.Orders
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The whole demo through the real app code. The server address does not exist (rotta.invalid): every answer
 * must come from the built-in backend, so nothing can leave the phone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class DemoFlowTest {
    private val context: Context = ApplicationProvider.getApplicationContext<Application>()
    private val db = Room.inMemoryDatabaseBuilder(context, RottaDatabase::class.java).allowMainThreadQueries().build()
    private val clock = ServerClock()
    private val state = AppState(context).also { it.clear() }
    private val file = File(context.filesDir, "demo-test.json").also { it.delete() }
    private val backend = DemoBackend(file, enabled = { state.demo.value })
    private val api = DriverApi(HttpCore("https://rotta.invalid/".toHttpUrl(), HttpCore.client(listOf(backend)), clock))
    private val auth = AuthSession(MemoryVault(null), onRevoked = {}) { api.refreshTokens(it) }.also { api.auth = it }
    private val trips = TripRepository(db, api)
    private val actions = ActionRepository(db, clock)
    private val proofs = ProofRepository(context, db, clock)
    private val tracking = TrackingRepository(db, api, state, clock)
    private val sync = SyncEngine(db, api, trips, proofs, tracking, state, clock)
    private val device = DeviceSession(db, api, auth, state, proofs, tracking, {}, backend::reset)

    @After fun close() {
        db.close()
        file.delete()
    }

    @Test fun `the demo day loads without a server`() = runTest {
        assertEquals(DeviceSession.Activation.Ok, device.startDemo())
        assertTrue(state.demo.value)
        assertEquals(SyncEngine.Result.Done, sync.run())
        val all = trips.trips().first()
        assertEquals(listOf(DemoData.TRIP_ID, DemoData.TOMORROW_ID), all.map { it.id })
        val trip = all.first { it.id == DemoData.TRIP_ID }
        assertEquals("PLANNED", trip.status)
        val stops = trips.stops(trip.id).first()
        assertEquals(8, stops.size)
        assertEquals("RETURN" to DemoData.COMPANY, stops.last().kind to stops.last().name)
        assertEquals("Magazzini Reno", stops[1].name)
        assertEquals(125_000L, stops[1].expectedCents)
        assertEquals(12, stops[1].parcelsTotal)
        assertTrue(state.profile.value?.active == true)
    }

    @Test fun `the demo shows orders, what the places need and tomorrow's trip`() = runTest {
        device.startDemo()
        sync.run()
        val today = trips.stops(DemoData.TRIP_ID).first()
        val year = java.time.LocalDate.now().year
        assertEquals("41/$year", today[1].commessaCode)
        assertEquals("Ceramiche Valsamoggia Spa", today[1].commessaCustomer)
        assertEquals(listOf(StopNeed.TAIL_LIFT, StopNeed.PALLET_JACK), today[1].needList)
        assertEquals(48, today[1].loadingDm)
        assertNull("a loose stop has no order", today[2].commessaCode)
        val tomorrow = trips.stops(DemoData.TOMORROW_ID).first()
        assertEquals(listOf("Modena", "Parma"), tomorrow.map { it.city })
        assertTrue(tomorrow.all { StopNeed.REFRIGERATED in it.needList })
        val cards = Orders.upcoming(trips.trips().first(), trips.allStops().first(), java.time.LocalDate.now().toString())
        assertEquals(listOf(DemoData.TRIP_ID, DemoData.TOMORROW_ID), cards.map { it.trip.id })
        assertEquals(listOf("41/$year", "42/$year"), cards[0].lines.map { it.code })
        // The demo company has „Letta“ on: the read goes out and comes back with the next pull.
        assertTrue(actions.markRead(tomorrow[1], enabled = true))
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertTrue(db.outbox().pending().isEmpty())
        assertTrue(trips.stops(DemoData.TOMORROW_ID).first()[1].readCurrent)
    }

    @Test fun `closing a stop and scanning parcels reach the demo server and come back on pull`() = runTest {
        device.startDemo()
        sync.run()
        val stop = DemoData.stopId(2)
        actions.scanParcel(stop, DemoData.barcodes(2).first())
        assertEquals(ActionRepository.Result.Queued, actions.closeStop(stop, Outcome.DONE, "Scaricato alla rampa 3", 125_000))
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(0, db.outbox().pendingCount())
        val view = trips.stops(DemoData.TRIP_ID).first().first { it.id == stop }
        assertEquals("DONE", view.status)
        assertEquals(1, view.parcelsScanned)
    }

    @Test fun `a trip run sends positions to the demo server and the history shows them`() = runTest {
        device.startDemo()
        sync.run()
        val run = tracking.begin(DemoData.TRIP_ID) as TrackingRepository.Begin.Started
        assertEquals(TrackingRepository.Uplink.Done, tracking.uplink())
        assertTrue(tracking.record(run.localId, System.currentTimeMillis(), 44.4948871, 11.3426163, 12f))
        tracking.pause(run.localId)
        tracking.resume(run.localId)
        assertEquals(TrackingRepository.Uplink.Done, tracking.uplink())
        sync.run()
        assertEquals("IN_PROGRESS", trips.trips().first().first { it.id == DemoData.TRIP_ID }.status)
        val history = api.history() as ApiResult.Ok
        assertEquals(44.4949, history.value.positions.single().lat, 0.0)
        tracking.end(run.localId)
        assertEquals(TrackingRepository.Uplink.Done, tracking.uplink())
        assertNull(tracking.currentSession())
    }

    @Test fun `leaving the demo forgets everything and turns the backend off`() = runTest {
        device.startDemo()
        sync.run()
        actions.closeStop(DemoData.stopId(3), Outcome.ABSENT, null, null)
        assertTrue(device.logout())
        assertFalse(state.demo.value)
        assertNull(state.identity.value)
        assertEquals(0, db.outbox().pendingCount())
        assertTrue(trips.trips().first().isEmpty())
        assertFalse("demo progress is gone", file.exists() && file.readText().contains(DemoData.stopId(3)))
        assertEquals(ApiResult.Offline, api.activate("x", null))
    }

    @Test fun `the demo survives an app restart`() = runTest {
        device.startDemo()
        sync.run()
        actions.closeStop(DemoData.stopId(2), Outcome.DONE, null, null)
        sync.run()
        val again = DemoBackend(file, enabled = { true })
        val api2 = DriverApi(HttpCore("https://rotta.invalid/".toHttpUrl(), HttpCore.client(listOf(again)), clock))
        api2.auth = AuthSession(MemoryVault("demo-refresh"), onRevoked = {}) { api2.refreshTokens(it) }
        val trip = (api2.trips() as ApiResult.Ok).value.trips.first { it.id == DemoData.TRIP_ID }
        assertEquals("DONE", trip.stops.first { it.id == DemoData.stopId(2) }.status)
    }
}
