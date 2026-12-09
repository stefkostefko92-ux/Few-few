package eu.carbonstealth.rotta.data

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.MemoryVault
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.TestServer
import eu.carbonstealth.rotta.sync.SyncEngine
import eu.carbonstealth.rotta.tracking.TrackingRepository

/** Everything the data layer needs, on an in-memory database and a scripted server. */
class Fixtures(val server: TestServer = TestServer()) : AutoCloseable {
    val context: Context = ApplicationProvider.getApplicationContext<Application>()
    val db: RottaDatabase = Room.inMemoryDatabaseBuilder(context, RottaDatabase::class.java).allowMainThreadQueries().build()
    val clock = ServerClock()
    val state = AppState(context).also { it.clear() }
    val vault = MemoryVault()
    var revokedCalls = 0
    val api: DriverApi = server.api(vault, clock) { revokedCalls++ }.also {
        it.onPasswordChangeRequired = { state.setMustChangePassword(true) }
        // An empty chat unless a test says otherwise: every sync round pulls it (android/SPEC inv. 33).
        server.always("GET /chat", eu.carbonstealth.rotta.net.TestServer.json(200, "{\"messages\":[]}"))
    }
    val trips = TripRepository(db, api)
    val actions = ActionRepository(db, clock)
    val proofs = ProofRepository(context, db, clock)
    val tracking = TrackingRepository(db, api, state, clock)
    val sync = SyncEngine(db, api, trips, proofs, tracking, state, clock)
    val device = DeviceSession(db, api, api.auth, state, proofs, tracking, stopTracking = {})

    fun activeProfile(samplingSeconds: Int = 300) = state.setProfile(
        ProfileDto(active = true, legalBasis = "INL_AUTHORIZATION", legalReference = "BO-1", samplingSeconds = samplingSeconds, liveViewRoles = listOf("DISPATCHER")),
    )

    fun identify(driverId: String = "drv-1") = state.setIdentity(Identity(driverId, "Mario Rossi", "Trasporti Esempio", "dev-1"))

    override fun close() {
        db.close()
        proofs.wipeFiles()
        server.close()
    }

    companion object {
        const val PAIR = """{"accessToken":"A1","refreshToken":"R1","deviceId":"dev-1"}"""

        fun tripsJson(vararg stops: String) = """
            {"trips":[{"id":"T1","date":"2026-12-02T00:00:00.000Z","status":"PLANNED","vehicle":{"plate":"FX391EY"},
            "stops":[${stops.joinToString(",")}]}]}
        """.trimIndent()

        fun stopJson(id: String, seq: Int, status: String = "PENDING", parcels: String = "[]", kind: String = "DELIVERY") =
            """{"id":"$id","tripId":"T1","seq":$seq,"kind":"$kind","name":"Cliente $seq","address":"Via Roma $seq",
               "city":"Bologna","status":"$status","expectedCents":125000,"parcels":$parcels,
               "customer":{"name":"Cliente $seq","phone":"+39 051 000000"}}"""
    }
}
