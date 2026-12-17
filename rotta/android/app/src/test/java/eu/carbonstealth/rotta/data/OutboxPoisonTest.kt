package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.UUID

/**
 * An operation whose stored payload cannot be read (an old app version, a damaged row) must not stop the queue:
 * before, it threw on every round and nothing behind it ever left the phone (android/SPEC inv. 8).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class OutboxPoisonTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private fun op(type: String, payload: String? = null, outcomeCode: String? = null, km: Int? = null) = OutboxOp(
        opId = UUID.randomUUID().toString(), type = type, stopId = "", outcomeCode = outcomeCode, note = null,
        collectedCents = null, barcode = null, at = f.clock.now(), tripId = "T1", km = km, payload = payload,
    )

    @Test fun `an unreadable checklist or month answer is set aside and the rest still goes`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        val checklist = op("CHECKLIST_SUBMIT", payload = "{not json")
        val month = op(MONTH_CONFIRM, payload = "{")
        val odometer = op("ODOMETER", outcomeCode = "START", km = 1000)
        listOf(checklist, month, odometer).forEach { f.db.outbox().insert(it) }
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"${odometer.opId}","status":"APPLIED"}]}"""))

        // Not every call of the round is scripted here: only that it does not throw matters.
        f.sync.run()

        val sent = f.server.sent("POST /sync").flatMap { req ->
            Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("ops").jsonArray
                .map { it.jsonObject.getValue("opId").jsonPrimitive.content }
        }
        assertEquals(listOf(odometer.opId), sent)
        val left = f.db.outbox().pending().map { it.opId }
        assertEquals("neither stays in the queue to block it", emptyList<String>(), left)
        assertEquals("the driver is told once that a month answer did not go", HoursRejection.MONTH, f.state.hoursRejected.value)
    }
}
