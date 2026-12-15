package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Fixtures.Companion.stopJson
import eu.carbonstealth.rotta.data.Fixtures.Companion.tripsJson
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Outbox, pull and revocation on a real (in-memory) Room database (android/SPEC inv. 4, 7–10). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class DataLayerTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private suspend fun pull(vararg stops: String) {
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(*stops)))
        f.trips.pull()
    }

    @Test fun `a closed stop shows as done at once, before the server answers`() = runTest {
        pull(stopJson("S1", 1), stopJson("S2", 2))
        assertEquals(ActionRepository.Result.Queued, f.actions.closeStop("S1", Outcome.DONE, " ok ", 125_000))
        val stops = f.trips.stops("T1").first()
        assertEquals("DONE", stops.first { it.id == "S1" }.effectiveStatus)
        assertEquals("PENDING", stops.first { it.id == "S2" }.effectiveStatus)
        assertEquals(ActionRepository.Result.AlreadyClosed, f.actions.closeStop("S1", Outcome.ABSENT, null, null))
    }

    @Test fun `limits of the server are checked before queueing`() = runTest {
        assertEquals(ActionRepository.Result.Invalid, f.actions.closeStop("S1", Outcome.DONE, "x".repeat(1_001), null))
        assertEquals(ActionRepository.Result.Invalid, f.actions.closeStop("S1", Outcome.DONE, null, 5_000_001))
        assertEquals(ActionRepository.Result.Invalid, f.actions.scanParcel("S1", "x".repeat(65)))
        assertEquals(0, f.db.outbox().pendingCount())
    }

    @Test fun `a pull keeps local scans and conflict notes`() = runTest {
        pull(stopJson("S1", 1, parcels = """[{"barcode":"CL1"},{"barcode":"CL2"}]"""))
        f.actions.scanParcel("S1", "CL1")
        f.db.trips().markConflict("S1")
        pull(stopJson("S1", 1, parcels = """[{"barcode":"CL1"},{"barcode":"CL2"}]"""))
        val stop = f.trips.stops("T1").first().single()
        assertEquals(1, stop.parcelsScanned)
        assertEquals(2, stop.parcelsTotal)
        assertTrue(stop.conflict)
        assertEquals("+39 051 000000", stop.customerPhone)
    }

    @Test fun `sync applies, marks conflicts and drops not-found operations`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2), stopJson("S3", 3))
        f.actions.closeStop("S1", Outcome.DONE, null, 125_000)
        f.actions.closeStop("S2", Outcome.REFUSED, "chiuso", null)
        f.actions.closeStop("S3", Outcome.ABSENT, null, null)
        val ops = f.db.outbox().pending()
        f.server.on(
            "POST /sync",
            json(
                200,
                """{"results":[
                  {"opId":"${ops[0].opId}","status":"APPLIED","stop":{"id":"S1","status":"DONE","version":1}},
                  {"opId":"${ops[1].opId}","status":"CONFLICT","stop":{"id":"S2","status":"DONE","version":2,"outcomeCode":"DONE"}},
                  {"opId":"${ops[2].opId}","status":"NOT_FOUND"}]}""",
            ),
        )
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1, "DONE"), stopJson("S2", 2, "DONE"))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        assertEquals(SyncEngine.Result.Done, f.sync.run())
        assertEquals(0, f.db.outbox().pendingCount())
        val stops = f.trips.stops("T1").first()
        assertTrue(stops.first { it.id == "S2" }.conflict)
        assertEquals(listOf("S1", "S2"), stops.map { it.id })
        val sent = Json.parseToJsonElement(f.server.sent("POST /sync").single().body!!.utf8()).jsonObject
        val first = sent.getValue("ops").jsonArray[0].jsonObject
        assertEquals("125000", first.getValue("collectedCents").jsonPrimitive.content)
    }

    @Test fun `a delivery tells the server how many proofs the stop has, so the POD email waits for them`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2))
        f.db.proofs().insert(ProofEntity("P1", "S1", "PHOTO", "p1.webp", "image/webp", 1L))
        f.db.proofs().insert(ProofEntity("P2", "S1", "SIGNATURE", "p2.webp", "image/webp", 2L, ProofEntity.SENT))
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.actions.closeStop("S2", Outcome.REFUSED, null, null)
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1), stopJson("S2", 2))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("POST /attachments", json(201, """{"id":"a1"}"""))
        f.sync.run()
        val ops = Json.parseToJsonElement(f.server.sent("POST /sync").first().body!!.utf8()).jsonObject.getValue("ops").jsonArray
        assertEquals("2", ops[0].jsonObject.getValue("proofCount").jsonPrimitive.content)
        assertNull("only a delivery carries it (server inv. 56)", ops[1].jsonObject["proofCount"])
    }

    @Test fun `a delay waits in the queue, shows at once, and goes out as STOP_DELAY`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2))
        assertEquals(ActionRepository.Result.Invalid, f.actions.reportDelay("S1", DelayReason.TRAFFIC, 3, null))
        assertEquals(ActionRepository.Result.Invalid, f.actions.reportDelay("S1", DelayReason.TRAFFIC, 30, "x".repeat(501)))
        assertEquals(ActionRepository.Result.Queued, f.actions.reportDelay("S1", DelayReason.TRAFFIC, 40, "  Coda in A14  "))
        val at = f.db.outbox().pending().single().at
        assertEquals(at + 40 * 60_000L, f.trips.stops("T1").first().first { it.id == "S1" }.expectedArrival)

        f.actions.closeStop("S2", Outcome.DONE, null, null)
        assertEquals("no delay for a closed stop", ActionRepository.Result.AlreadyClosed, f.actions.reportDelay("S2", DelayReason.OTHER, 15, null))

        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1), stopJson("S2", 2))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.sync.run()
        val op = Json.parseToJsonElement(f.server.sent("POST /sync").first().body!!.utf8()).jsonObject.getValue("ops").jsonArray
            .map { it.jsonObject }.single { it.getValue("type").jsonPrimitive.content == "STOP_DELAY" }
        assertEquals("TRAFFIC", op.getValue("reason").jsonPrimitive.content)
        assertEquals("40", op.getValue("minutes").jsonPrimitive.content)
        assertEquals("Coda in A14", op.getValue("note").jsonPrimitive.content)
        assertTrue(op.containsKey("reportedAt"))
    }

    @Test fun `the server's delay shows when nothing waits in the queue`() = runTest {
        f.identify()
        pull(stopJson("S1", 1).replace("\"status\":\"PENDING\"", "\"status\":\"PENDING\",\"delayEtaAt\":\"2026-12-02T08:40:00.000Z\""))
        assertEquals(Times.parse("2026-12-02T08:40:00.000Z"), f.trips.stops("T1").first().single().expectedArrival)
    }

    @Test fun `the checklist template comes with the sync and the trip knows when it was filled in`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always(
            "GET /trips",
            json(200, tripsJson(stopJson("S1", 1)).replace("\"status\":\"PLANNED\"", "\"status\":\"PLANNED\",\"checklist\":{\"submittedAt\":\"2026-12-02T06:40:00.000Z\",\"issues\":1}")),
        )
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.server.always("GET /checklist", json(200, CHECKLIST))
        f.sync.run()
        val t = f.state.checklist.value
        assertEquals("c1", t?.id)
        assertEquals(listOf("Pneumatici e luci a posto", "Documenti a bordo"), t?.items?.map { it.text })
        assertEquals(Times.parse("2026-12-02T06:40:00.000Z"), f.db.trips().observeTrips().first().single().checklistAt)
    }

    @Test fun `a filled-in checklist waits in the queue and goes out whole as CHECKLIST_SUBMIT`() = runTest {
        f.identify()
        pull(stopJson("S1", 1))
        val items = listOf("i1", "i2")
        assertEquals(
            "every question needs an answer",
            ActionRepository.Result.Invalid,
            f.actions.submitChecklist("T1", "c1", items, listOf(ChecklistAnswer("i1", true, null))),
        )
        assertEquals(
            ActionRepository.Result.Queued,
            f.actions.submitChecklist("T1", "c1", items, listOf(ChecklistAnswer("i1", true, null), ChecklistAnswer("i2", false, "  Manca il triangolo  "))),
        )
        assertEquals(setOf("T1"), f.db.outbox().observeChecklistPending().first().toSet())
        assertEquals("only once per trip", ActionRepository.Result.AlreadyClosed, f.actions.submitChecklist("T1", "c1", items, listOf(ChecklistAnswer("i1", true, null), ChecklistAnswer("i2", true, null))))

        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.sync.run()
        val op = Json.parseToJsonElement(f.server.sent("POST /sync").first().body!!.utf8()).jsonObject.getValue("ops").jsonArray.single().jsonObject
        assertEquals("CHECKLIST_SUBMIT", op.getValue("type").jsonPrimitive.content)
        assertEquals("T1", op.getValue("tripId").jsonPrimitive.content)
        assertEquals("c1", op.getValue("templateId").jsonPrimitive.content)
        val answers = op.getValue("answers").jsonArray.map { it.jsonObject }
        assertEquals(listOf("true", "false"), answers.map { it.getValue("ok").jsonPrimitive.content })
        assertEquals("Manca il triangolo", answers[1].getValue("note").jsonPrimitive.content)
    }

    @Test fun `the planned leg to each stop comes with the trip`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2).replace("\"status\":\"PENDING\"", "\"status\":\"PENDING\",\"legDistanceM\":41200,\"legDurationS\":2760"))
        val s2 = f.trips.stops("T1").first().single { it.id == "S2" }
        assertEquals(41_200, s2.legDistanceM)
        assertEquals(2_760, s2.legDurationS)
    }

    @Test fun `odometer readings - once each, the end after the start and at most 2000 km more`() = runTest {
        f.identify()
        pull(stopJson("S1", 1))
        assertEquals(ActionRepository.Result.Invalid, f.actions.recordOdometer("T1", OdometerKind.START, -1))
        assertEquals(ActionRepository.Result.Queued, f.actions.recordOdometer("T1", OdometerKind.START, 120_000))
        assertEquals(ActionRepository.Result.AlreadyClosed, f.actions.recordOdometer("T1", OdometerKind.START, 120_001))
        assertEquals(ActionRepository.Result.Invalid, f.actions.recordOdometer("T1", OdometerKind.END, 119_999))
        assertEquals(ActionRepository.Result.Invalid, f.actions.recordOdometer("T1", OdometerKind.END, 122_001))
        assertEquals(ActionRepository.Result.Queued, f.actions.recordOdometer("T1", OdometerKind.END, 120_412))
        assertEquals(OdometerState(120_000, 120_412), f.actions.odometer("T1"))

        f.server.on("POST /sync", json(200, """{"results":[]}"""))
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.sync.run()
        val ops = Json.parseToJsonElement(f.server.sent("POST /sync").first().body!!.utf8()).jsonObject.getValue("ops").jsonArray.map { it.jsonObject }
        assertEquals(listOf("START", "END"), ops.map { it.getValue("kind").jsonPrimitive.content })
        assertEquals(listOf("120000", "120412"), ops.map { it.getValue("km").jsonPrimitive.content })
        assertEquals(listOf("ODOMETER", "ODOMETER"), ops.map { it.getValue("type").jsonPrimitive.content })
    }

    @Test fun `the server's readings count as recorded`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(stopJson("S1", 1)).replace("\"status\":\"PLANNED\"", "\"status\":\"PLANNED\",\"odometerStartKm\":88000")))
        f.trips.pull()
        assertEquals(OdometerState(88_000, null), f.actions.odometer("T1"))
        assertEquals(ActionRepository.Result.AlreadyClosed, f.actions.recordOdometer("T1", OdometerKind.START, 88_001))
    }

    @Test fun `a 400 isolates the bad operation and the others still go`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2))
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.actions.closeStop("S2", Outcome.DONE, null, null)
        val good = f.db.outbox().pending()[1].opId
        f.server.on("POST /sync", json(400, """{"error":"VALIDATION"}"""), json(400, """{"error":"VALIDATION"}"""))
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"$good","status":"APPLIED"}]}"""))
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1), stopJson("S2", 2, "DONE"))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        f.sync.run()
        assertEquals(0, f.db.outbox().pendingCount())
        assertEquals(3, f.server.sent("POST /sync").size)
    }

    @Test fun `only a 400 rejects - a 403, 404, 408 or 409 keeps the work queued for the next round`() = runTest {
        f.identify()
        pull(stopJson("S1", 1), stopJson("S2", 2))
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.actions.closeStop("S2", Outcome.DONE, null, null)
        f.server.always("GET /trips", json(200, tripsJson(stopJson("S1", 1), stopJson("S2", 2))))
        f.server.always("GET /tracking/me", json(200, """{"profile":{"active":false},"session":{"open":false}}"""))
        for (status in listOf(403, 404, 408, 409)) {
            f.server.on("POST /sync", json(status, """{"error":"X"}"""))
            f.sync.run()
            assertEquals("after $status", 2, f.db.outbox().pendingCount())
        }
        // Nothing was bisected: every request carried both operations (OkHttp itself repeats a 408 once).
        val sizes = f.server.sent("POST /sync").map {
            Json.parseToJsonElement(it.body!!.utf8()).jsonObject.getValue("ops").jsonArray.size
        }
        assertTrue(sizes.toString(), sizes.isNotEmpty() && sizes.all { it == 2 })
        val stops = f.trips.stops("T1").first()
        assertTrue(stops.all { it.effectiveStatus == "DONE" })
    }

    @Test fun `a signature taken back leaves neither the row nor the file`() = runTest {
        val id = f.proofs.addSignature("S1", byteArrayOf(1, 2, 3))
        assertEquals(1, f.db.proofs().countForStop("S1"))
        f.proofs.discard(id)
        assertEquals(0, f.db.proofs().countForStop("S1"))
        assertNull(f.db.proofs().byId(id))
    }

    @Test fun `a queued read is not unsent work when signing out`() = runTest {
        pull(stopJson("S1", 1))
        val stop = f.trips.stops("T1").first().single()
        assertTrue(f.actions.markRead(stop, enabled = true))
        assertEquals("„Letta“ is not the driver's own action (android/SPEC inv. 47)", 0, f.device.unsentCount())
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        assertEquals(1, f.device.unsentCount())
    }

    @Test fun `revocation keeps unsent work for the same driver and wipes it for another`() = runTest {
        f.identify("drv-1")
        pull(stopJson("S1", 1))
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.device.onRevoked(now = 1_000L)
        assertNull(f.state.identity.value)
        assertEquals(1, f.device.unsentCount())

        f.server.on("POST /activate", json(200, """{"accessToken":"A","refreshToken":"R","deviceId":"d2","driver":{"id":"drv-1","firstName":"Mario","lastName":"Rossi","locale":"it"},"company":{"id":"c","name":"Trasporti"}}"""))
        assertEquals(DeviceSession.Activation.Ok, f.device.activate("rotta1:0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.AbCdEfGhIjKlMnOpQrSt", null))
        assertEquals(1, f.db.outbox().pendingCount())

        f.device.onRevoked(now = 2_000L)
        f.server.on("POST /activate", json(200, """{"accessToken":"A","refreshToken":"R","deviceId":"d3","driver":{"id":"drv-2","firstName":"Ana","lastName":"Pop","locale":"ro"},"company":{"id":"c","name":"Trasporti"}}"""))
        f.device.activate("0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.AbCdEfGhIjKlMnOpQrSt", null)
        assertEquals(0, f.db.outbox().pendingCount())
        assertEquals("drv-2", f.state.identity.value?.driverId)
    }

    @Test fun `kept work is discarded after seven days`() = runTest {
        f.identify("drv-1")
        pull(stopJson("S1", 1))
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.device.onRevoked(now = 0L)
        f.device.purgeExpiredKept(now = 6 * 86_400_000L)
        assertEquals(1, f.db.outbox().pendingCount())
        f.device.purgeExpiredKept(now = 8 * 86_400_000L)
        assertEquals(0, f.db.outbox().pendingCount())
        assertNull(f.state.revocation.value)
    }

    @Test fun `a code that is not ours never reaches the network`() = runTest {
        assertEquals(DeviceSession.Activation.InvalidCode, f.device.activate("https://evil.example/x", null))
        assertTrue(f.server.sent("POST /activate").isEmpty())
    }

    private companion object {
        const val CHECKLIST = """{"template":{"id":"c1","required":true,"items":[
            {"id":"i1","seq":1,"text":"Pneumatici e luci a posto","critical":true},
            {"id":"i2","seq":2,"text":"Documenti a bordo","critical":false}]}}"""
    }
}
