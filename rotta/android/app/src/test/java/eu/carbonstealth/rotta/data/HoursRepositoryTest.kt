package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.HoursInfoText
import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.net.OtherWeekDto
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
import java.io.File

/** „Ore“ on the phone (android/SPEC inv. 48): the cache, the order of the punches, the queue and the refusal. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class HoursRepositoryTest {
    private val f = Fixtures()
    private val hours = HoursRepository(f.db, f.api, f.state, f.clock, File(f.context.cacheDir, "hours-test"))
    private val sync = SyncEngine(f.db, f.api, f.trips, f.proofs, f.tracking, f.state, f.clock, hours = hours)
    private val month = hours.currentMonth()

    @After fun close() {
        hours.wipeFiles()
        f.close()
    }

    private fun answer(
        status: String = "OPEN",
        acknowledged: Boolean = false,
        last: String? = null,
        today: String = "[]",
        version: Int = 2,
        punches: Boolean = true,
        textRev: Int = HoursInfoText.REV,
    ) = json(
        200,
        """{"enabled":true,"punches":$punches,"info":{"version":"2026-12:ab12cd34","acknowledged":$acknowledged,"textRev":$textRev,"controller":"Trasporti Rossi S.r.l.",
        "address":null,"contact":"privacy@rossi.example","dpo":null,"consultant":null,"disciplinary":false,"retentionYears":5,"noticeUrl":null},
        "month":"$month","status":"$status","version":$version,"weeks":[{"monday":"2026-11-30","otherMinutes":null},{"monday":"2026-12-07","otherMinutes":null}],
        "confirmedAt":null,"otherEmployer":null,"disputedAt":null,"days":[],"totals":null,"today":$today,
        "lastPunch":${last?.let { """{"kind":"$it","at":"2026-12-04T06:00:00.000Z"}""" } ?: "null"},"nextAllowed":[],"corrections":[]}""",
    )

    private suspend fun load(response: mockwebserver3.MockResponse) {
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /hours/$month", response)
        assertTrue(hours.refresh(month))
    }

    private fun sentOps() = f.server.sent("POST /sync").flatMap { req ->
        Json.parseToJsonElement(req.body!!.utf8()).jsonObject.getValue("ops").jsonArray.map { it.jsonObject }
    }

    @Test fun `enabled true opens the section and keeps the answer, enabled false closes it and drops the copies`() = runTest {
        load(answer())
        assertTrue(f.state.hoursEnabled.value)
        assertEquals("OPEN", hours.observe(month).first()?.status)
        f.server.on("GET /hours/$month", json(200, """{"enabled":false}"""))
        assertTrue(hours.refresh(month))
        assertFalse(f.state.hoursEnabled.value)
        assertEquals(null, hours.observe(month).first())
    }

    @Test fun `an older server without the route closes the section, a failure keeps the last copy`() = runTest {
        load(answer())
        f.server.on("GET /hours/$month", json(503, "{}"))
        assertFalse(hours.refresh(month))
        assertTrue(f.state.hoursEnabled.value)
        assertEquals("OPEN", hours.observe(month).first()?.status)
        // A 404 that is not ours (a proxy, a captive portal) says nothing about the section.
        f.server.on("GET /hours/$month", json(404, "<html>Not Found</html>"))
        assertFalse(hours.refresh(month))
        assertTrue(f.state.hoursEnabled.value)
        assertEquals("OPEN", hours.observe(month).first()?.status)
        f.server.on("GET /hours/$month", json(404, """{"error":"NOT_FOUND"}"""))
        assertFalse(hours.refresh(month))
        assertFalse(f.state.hoursEnabled.value)
        assertEquals(null, hours.observe(month).first())
    }

    @Test fun `no punch before the information is read, and Ho letto unlocks it at once`() = runTest {
        load(answer())
        assertEquals(HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.START))
        assertEquals(HoursRepository.Result.Queued, hours.acknowledge())
        assertEquals(HoursRepository.Result.Queued, hours.acknowledge())
        assertEquals("the ack is queued once", 1, f.db.outbox().pending().count { it.type == HOURS_INFO_ACK })
        assertEquals(HoursRepository.Result.Queued, hours.punch(ShiftKind.START))
    }

    @Test fun `the ack carries the version of the information and the punches wait for it`() = runTest {
        f.identify()
        load(answer())
        hours.acknowledge()
        assertEquals("2026-12:ab12cd34", f.db.outbox().pending().single().payload)
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(acknowledged = true))
        sync.run()
        val op = sentOps().single()
        assertEquals(setOf("type", "opId", "version", "textRev"), op.keys)
        assertEquals("2026-12:ab12cd34", op.getValue("version").jsonPrimitive.content)
        assertEquals(HoursInfoText.REV.toString(), op.getValue("textRev").jsonPrimitive.content)
    }

    @Test fun `a text newer than this app cannot be confirmed and nothing is queued`() = runTest {
        load(answer(textRev = HoursInfoText.REV + 1))
        assertEquals(HoursRepository.Result.Invalid, hours.acknowledge())
        assertEquals(0, f.db.outbox().pending().count { it.type == HOURS_INFO_ACK })
        assertEquals("still no punch", HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.START))
    }

    @Test fun `without punches there is no shift to start`() = runTest {
        load(answer(acknowledged = true, punches = false))
        assertEquals(HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.START))
    }

    @Test fun `yes needs at least one week of 0 to 4200 minutes`() = runTest {
        f.identify()
        load(answer(status = "CLOSED", version = 4))
        assertEquals(HoursRepository.Result.Invalid, hours.confirm(month, true, emptyList()))
        assertEquals(HoursRepository.Result.Invalid, hours.confirm(month, true, listOf(OtherWeekDto("2026-12-07", 4201))))
        assertEquals(HoursRepository.Result.Queued, hours.confirm(month, true, listOf(OtherWeekDto("2026-12-07", 450))))
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(status = "CLOSED", version = 4))
        sync.run()
        val op = sentOps().single()
        assertEquals(setOf("type", "opId", "month", "version", "otherEmployer", "otherWeeks"), op.keys)
        assertEquals("450", op.getValue("otherWeeks").jsonArray.single().jsonObject.getValue("minutes").jsonPrimitive.content)
    }

    @Test fun `no answer about other employers sends no weeks`() = runTest {
        f.identify()
        load(answer(status = "CLOSED", version = 4))
        assertEquals(HoursRepository.Result.Queued, hours.confirm(month, false, listOf(OtherWeekDto("2026-12-07", 450))))
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(status = "CLOSED", version = 4))
        sync.run()
        assertEquals(setOf("type", "opId", "month", "version", "otherEmployer"), sentOps().single().keys)
    }

    @Test fun `the order counts the queued punches and a wrong one is not queued`() = runTest {
        load(answer(acknowledged = true))
        assertEquals(HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.END))
        assertEquals(HoursRepository.Result.Queued, hours.punch(ShiftKind.START))
        assertEquals(HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.START))
        assertEquals(HoursRepository.Result.NotAllowed, hours.punch(ShiftKind.BREAK_END))
        assertEquals(HoursRepository.Result.Queued, hours.punch(ShiftKind.BREAK_START))
        assertEquals(HoursRepository.Result.Queued, hours.punch(ShiftKind.BREAK_END))
        assertEquals(listOf("START", "BREAK_START", "BREAK_END"), f.db.outbox().pending().filter { it.type == "SHIFT_PUNCH" }.map { it.outcomeCode })
    }

    @Test fun `a punch goes out with the kind and the time only, and never touches the run`() = runTest {
        f.identify()
        load(answer(acknowledged = true))
        hours.punch(ShiftKind.START)
        val opId = f.db.outbox().pending().single().opId
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"$opId","status":"APPLIED"}]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(acknowledged = true, last = "START"))
        sync.run()
        val op = sentOps().single()
        assertEquals(setOf("type", "opId", "kind", "at"), op.keys)
        assertEquals("SHIFT_PUNCH", op.getValue("type").jsonPrimitive.content)
        assertEquals("START", op.getValue("kind").jsonPrimitive.content)
        assertTrue(op.getValue("at").jsonPrimitive.content.endsWith("Z"))
        assertTrue("no session, no position", f.server.sent("POST /tracking/start").isEmpty() && f.server.sent("POST /positions").isEmpty())
        assertEquals("START", hours.observe(month).first()?.lastPunch?.kind)
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `a refused punch is said once and not tried again`() = runTest {
        f.identify()
        load(answer(acknowledged = true))
        hours.punch(ShiftKind.START)
        val opId = f.db.outbox().pending().single().opId
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"$opId","status":"CONFLICT"}]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(acknowledged = true))
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(HoursRejection.PUNCH, f.state.hoursRejected.value)
        assertTrue(f.db.outbox().pending().isEmpty())
        sync.run()
        assertEquals("no second attempt", 1, f.server.sent("POST /sync").size)
    }

    @Test fun `the month is answered only when it waits for the driver, once, with its version`() = runTest {
        load(answer(status = "OPEN"))
        assertEquals(HoursRepository.Result.NotAllowed, hours.confirm(month, otherEmployer = false))
        f.server.on("GET /hours/$month", answer(status = "CLOSED", version = 4))
        hours.refresh(month)
        assertEquals(HoursRepository.Result.Invalid, hours.dispute(month, "   "))
        assertEquals(HoursRepository.Result.Invalid, hours.dispute(month, "x".repeat(1001)))
        assertEquals(HoursRepository.Result.Queued, hours.confirm(month, otherEmployer = true, otherWeeks = listOf(OtherWeekDto("2026-12-07", 60))))
        assertEquals(HoursRepository.Result.NotAllowed, hours.dispute(month, "Manca un giorno"))
        val op = f.db.outbox().pending().single { it.type == MONTH_CONFIRM }
        assertTrue(op.payload!!.contains("\"version\":4") && op.payload.contains("\"otherEmployer\":true"))
    }

    @Test fun `a refused month answer is said once, apart from a punch`() = runTest {
        f.identify()
        load(answer(status = "CLOSED", version = 4))
        assertEquals(HoursRepository.Result.Queued, hours.confirm(month, otherEmployer = false))
        val opId = f.db.outbox().pending().single().opId
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"$opId","status":"CONFLICT"}]}"""))
        f.server.always("GET /trips", json(200, """{"trips":[]}"""))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /hours/$month", answer(status = "CLOSED", version = 5))
        assertEquals(SyncEngine.Result.Done, sync.run())
        assertEquals(HoursRejection.MONTH, f.state.hoursRejected.value)
        assertTrue(f.db.outbox().pending().isEmpty())
    }

    @Test fun `the hours flags go with the data when the phone starts clean`() = runTest {
        load(answer())
        f.state.setHoursRejected(HoursRejection.PUNCH)
        f.device.discardKept()
        assertFalse(f.state.hoursEnabled.value)
        assertEquals(null, f.state.hoursRejected.value)
        assertEquals(null, hours.observe(month).first())
    }
}
