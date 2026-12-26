package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.HoursRepository.Result.Invalid
import eu.carbonstealth.rotta.data.HoursRepository.Result.NotAllowed
import eu.carbonstealth.rotta.data.HoursRepository.Result.Queued
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** „Assenze“ in „Ore“ (android/SPEC inv. 49): what is queued, what goes out, what the server refused. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class AbsenceRepositoryTest {
    private val f = Fixtures()
    private val hours = HoursRepository(f.db, f.api, f.state, f.clock, File(f.context.cacheDir, "absence-test"))
    private val absences = AbsenceRepository(f.db, hours)
    private val sync = SyncEngine(f.db, f.api, f.trips, f.proofs, f.tracking, f.state, f.clock, hours = hours)
    private val month = hours.currentMonth()
    private val day = month.atDay(10)

    @After fun close() {
        hours.wipeFiles()
        f.close()
    }

    private fun answer(acknowledged: Boolean = true, list: String? = "[]") = json(
        200,
        """{"enabled":true,"punches":true,"info":{"version":"2026-12:ab12cd34","acknowledged":$acknowledged,"controller":"Trasporti Rossi S.r.l.",
        "contact":"privacy@rossi.example","absences":${list != null}},"month":"$month","status":"OPEN","version":0,"days":[],"today":[],
        "lastPunch":null,"nextAllowed":[],"corrections":[],"absences":${list ?: "null"}}""",
    )

    private suspend fun load(response: mockwebserver3.MockResponse) {
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /hours/$month", response)
        assertTrue(hours.refresh(month))
    }

    private suspend fun send(
        status: Int = 200,
        hoursAnswer: mockwebserver3.MockResponse = answer(),
        results: (List<OutboxOp>) -> String = { """{"results":[]}""" },
    ): List<JsonObject> {
        f.server.on("POST /sync", json(status, results(f.db.outbox().pending())))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", hoursAnswer)
        assertEquals(SyncEngine.Result.Done, sync.run())
        return f.server.sent("POST /sync").flatMap { req ->
            Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("ops").jsonArray.map { it.jsonObject }
        }
    }

    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content

    /** Every row of the queue, whatever its state: what is still on the phone. */
    private fun outboxRows(): Int = f.db.openHelper.readableDatabase.query("SELECT COUNT(*) FROM outbox").use { it.moveToFirst(); it.getInt(0) }

    private fun applied(ops: List<OutboxOp>) = ops.joinToString(",", "{\"results\":[", "]}") { """{"opId":"${it.opId}","status":"APPLIED"}""" }

    @Test fun `a company without absences gets no request and no notice`() = runTest {
        load(answer(list = null))
        assertEquals(NotAllowed, absences.request(AbsenceKind.FERIE, day, day, null))
        assertEquals(NotAllowed, absences.notice(AbsenceKind.MALATTIA, day, day, null))
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `a new record waits for Ho letto, and the queued one counts`() = runTest {
        load(answer(acknowledged = false))
        assertEquals(NotAllowed, absences.request(AbsenceKind.FERIE, day, day, null))
        assertEquals(NotAllowed, absences.notice(AbsenceKind.MALATTIA, day, day, null))
        assertEquals(Queued, hours.acknowledge())
        assertEquals(Queued, absences.request(AbsenceKind.FERIE, day, day, null))
    }

    @Test fun `the phone checks what the server checks before queueing`() = runTest {
        load(answer())
        assertEquals("sickness is not asked for", Invalid, absences.request(AbsenceKind.MALATTIA, day, day, null))
        assertEquals("leave is not given notice of", Invalid, absences.notice(AbsenceKind.FERIE, day, day, null))
        assertEquals(Invalid, absences.request(AbsenceKind.FERIE, day, day.minusDays(1), null))
        assertEquals(Invalid, absences.request(AbsenceKind.PERMESSO, day, day.plusDays(1), 60))
        assertEquals(Invalid, absences.request(AbsenceKind.PERMESSO, day, day, 10))
        assertEquals(Invalid, absences.notice(AbsenceKind.MALATTIA, day, day, "flu, 38"))
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `a request goes out with the kind, the days and the hours, nothing else`() = runTest {
        f.identify()
        load(answer())
        assertEquals(Queued, absences.request(AbsenceKind.PERMESSO, day, day, 90))
        assertEquals(Queued, absences.request(AbsenceKind.FERIE, day.plusDays(2), day.plusDays(4), null))
        val (part, full) = send(results = ::applied)
        assertEquals(setOf("type", "opId", "kind", "fromDate", "toDate", "minutes"), part.keys)
        assertEquals("ABSENCE_REQUEST", part.text("type"))
        assertEquals("PERMESSO", part.text("kind"))
        assertEquals(day.toString(), part.text("fromDate"))
        assertEquals(day.toString(), part.text("toDate"))
        assertEquals("90", part.text("minutes"))
        assertEquals(setOf("type", "opId", "kind", "fromDate", "toDate"), full.keys)
        assertEquals(day.plusDays(4).toString(), full.text("toDate"))
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `a notice carries only the protocol number, and a blank one is left out`() = runTest {
        f.identify()
        load(answer())
        assertEquals(Queued, absences.notice(AbsenceKind.MALATTIA, day, day.plusDays(1), "  PUC-123456 "))
        assertEquals(Queued, absences.notice(AbsenceKind.INFORTUNIO, day.plusDays(3), day.plusDays(3), "   "))
        val (sick, injury) = send()
        assertEquals(setOf("type", "opId", "kind", "fromDate", "toDate", "protocol"), sick.keys)
        assertEquals("MALATTIA_NOTICE", sick.text("type"))
        assertEquals("PUC-123456", sick.text("protocol"))
        assertEquals(setOf("type", "opId", "kind", "fromDate", "toDate"), injury.keys)
        assertEquals("INFORTUNIO", injury.text("kind"))
    }

    @Test fun `only an own request still waiting can be cancelled, once, without a new Ho letto`() = runTest {
        f.identify()
        val list = """[{"id":"a1","kind":"FERIE","fromDate":"$day","toDate":"$day","minutes":null,"status":"REQUESTED","origin":"DRIVER","protocol":false},
            {"id":"a2","kind":"FERIE","fromDate":"$day","toDate":"$day","minutes":null,"status":"APPROVED","origin":"DRIVER","protocol":false},
            {"id":"a3","kind":"MALATTIA","fromDate":"$day","toDate":"$day","minutes":null,"status":"APPROVED","origin":"DRIVER","protocol":true}]"""
        load(answer(acknowledged = false, list = list))
        assertEquals(NotAllowed, absences.cancel(month, "a2"))
        assertEquals(NotAllowed, absences.cancel(month, "a3"))
        assertEquals(NotAllowed, absences.cancel(month, "a9"))
        assertEquals(Queued, absences.cancel(month, "a1"))
        assertEquals(NotAllowed, absences.cancel(month, "a1"))
        val op = send().single()
        assertEquals(setOf("type", "opId", "absenceId"), op.keys)
        assertEquals("ABSENCE_CANCEL", op.text("type"))
        assertEquals("a1", op.text("absenceId"))
    }

    @Test fun `a refused absence is said once, apart from punches and months, and not tried again`() = runTest {
        f.identify()
        load(answer())
        assertEquals(Queued, absences.request(AbsenceKind.FERIE, day, day, null))
        send { ops -> """{"results":[{"opId":"${ops.single().opId}","status":"CONFLICT"}]}""" }
        assertEquals(HoursRejection.ABSENCE, f.state.hoursRejected.value)
        assertTrue(f.db.outbox().pending().isEmpty())
        sync.run()
        assertEquals("no second attempt", 1, f.server.sent("POST /sync").size)
    }

    @Test fun `an absence the server cannot take leaves the phone with its kind and number, said once`() = runTest {
        f.identify()
        load(answer())
        assertEquals(Queued, absences.notice(AbsenceKind.MALATTIA, day, day, "PUC-123456"))
        send(status = 400)
        assertEquals(HoursRejection.ABSENCE, f.state.hoursRejected.value)
        assertEquals("not kept as rejected either", 0, outboxRows())
    }

    @Test fun `an unreadable absence never goes out and never stays`() = runTest {
        f.identify()
        load(answer())
        f.db.outbox().insert(hours.op(ABSENCE_REQUEST, payload = "{not json"))
        assertTrue(send().isEmpty())
        assertTrue("nothing sent", f.server.sent("POST /sync").isEmpty())
        assertEquals(HoursRejection.ABSENCE, f.state.hoursRejected.value)
        assertEquals(0, outboxRows())
    }

    @Test fun `a withdrawn request shows as withdrawn even when the month cannot be read again`() = runTest {
        f.identify()
        val list = """[{"id":"a1","kind":"FERIE","fromDate":"$day","toDate":"$day","minutes":null,"status":"REQUESTED","origin":"DRIVER","protocol":false}]"""
        load(answer(list = list))
        assertEquals(Queued, absences.cancel(month, "a1"))
        send(hoursAnswer = json(503, "{}"), results = ::applied)
        assertEquals("CANCELLED", hours.cached(month)?.absences?.single()?.status)
        assertEquals("no second withdrawal of the same request", NotAllowed, absences.cancel(month, "a1"))
    }
}
