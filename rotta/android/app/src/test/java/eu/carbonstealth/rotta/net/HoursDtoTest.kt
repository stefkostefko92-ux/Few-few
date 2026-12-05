package eu.carbonstealth.rotta.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** `GET /hours/{month}` (android/SPEC inv. 48): a value of a newer server never breaks the parse. */
class HoursDtoTest {
    private fun parse(text: String) = RottaJson.decodeFromString(HoursResponse.serializer(), text)

    @Test fun `a module that is off is just enabled false`() {
        assertFalse(parse("""{"enabled":false}""").enabled)
    }

    @Test fun `the full answer of the server`() {
        val r = parse(
            """{"enabled":true,"punches":true,"info":{"version":"2026-12:ab12cd34","acknowledged":true,"controller":"Trasporti Rossi S.r.l.",
            "address":"Via Roma 1, 20100 Milano (MI)","contact":"privacy@rossi.example","dpo":"dpo@rossi.example","consultant":"Studio Bianchi",
            "sources":{"app":true,"tacho":false},"disciplinary":true,"disciplinarySince":"2026-12-01","retentionYears":5,
            "noticeUrl":"https://rossi.example/informativa"},
            "weeks":[{"monday":"2026-11-30","otherMinutes":null},{"monday":"2026-12-07","otherMinutes":450}],
            "corrections":[{"type":"PUNCH_ADDED","date":"2026-12-02","at":"2026-12-02T06:00:00.000Z","punchKind":"START","category":null,"minutes":null,"reason":"Telefono scarico"},
            {"type":"ADJUSTMENT","date":"2026-12-03","at":null,"punchKind":null,"category":"WORK","minutes":-30,"reason":"Pausa non timbrata"}],
            "month":"2026-12","status":"CLOSED","version":3,
            "confirmedAt":null,"otherEmployer":null,"disputedAt":null,
            "days":[{"date":"2026-12-01","source":"TACHO","drivingMin":300,"otherWorkMin":0,"availableMin":0,"breakMin":45,
            "adjustWorkMin":0,"adjustAvailableMin":0,"workMin":480,"ordinaryMin":480,"overtimeMin":0,"nightMin":0,"holidayMin":0,
            "sundayMin":0,"holiday":false,"warnings":["NO_BREAK_6H"]}],
            "totals":{"drivingMin":300,"otherWorkMin":0,"availableMin":0,"breakMin":45,"workMin":480,"ordinaryMin":480,
            "overtimeMin":0,"nightMin":0,"holidayMin":0,"sundayMin":0},
            "today":[{"kind":"START","at":"2026-12-04T06:00:00.000Z","source":"APP"}],
            "lastPunch":{"kind":"START","at":"2026-12-04T06:00:00.000Z"},"nextAllowed":["BREAK_START","END"]}""",
        )
        assertEquals("CLOSED", r.status)
        assertEquals(3, r.version)
        assertEquals(480, r.days.single().workMin)
        assertEquals(listOf("NO_BREAK_6H"), r.days.single().warnings)
        assertEquals(480, r.totals?.workMin)
        assertEquals("START", r.lastPunch?.kind)
        assertNull(r.confirmedAt)
        assertTrue(r.punches)
        assertEquals("2026-12:ab12cd34", r.info?.version)
        assertTrue(r.info?.acknowledged == true && r.info.disciplinary == true)
        assertEquals("dpo@rossi.example", r.info?.dpo)
        assertEquals(HoursSourcesDto(app = true, tacho = false), r.info?.sources)
        assertEquals("2026-12-01", r.info?.disciplinarySince)
        assertEquals(listOf(null, 450), r.weeks.map { it.otherMinutes })
        assertEquals(listOf("PUNCH_ADDED", "ADJUSTMENT"), r.corrections.map { it.type })
        assertEquals(-30, r.corrections[1].minutes)
        assertNull(r.corrections[1].at)
    }

    @Test fun `without punches and without the optional contacts the answer still parses`() {
        val r = parse(
            """{"enabled":true,"punches":false,"info":{"version":"v1","acknowledged":false,"controller":"Rossi","address":null,"contact":null,
            "dpo":null,"consultant":null,"disciplinary":false,"retentionYears":5,"noticeUrl":null},"month":"2026-12","status":"OPEN","version":1,
            "weeks":[],"days":[],"totals":null,"today":[],"lastPunch":null,"nextAllowed":[],"corrections":[]}""",
        )
        assertFalse(r.punches)
        assertNull(r.info?.dpo)
        assertNull(r.info?.contact)
        // Без `sources` и `disciplinarySince` (по-стар сървър): двата източника, без дата.
        assertEquals(HoursSourcesDto(app = true, tacho = true), r.info?.sources)
        assertNull(r.info?.disciplinarySince)
        assertNull(r.info?.noticeUrl)
        assertFalse(r.info?.acknowledged == true)
    }

    @Test fun `a server that sends no punches field is treated as without punches`() {
        assertFalse(parse("""{"enabled":true,"month":"2026-12"}""").punches)
    }

    @Test fun `a correction type of a newer server is kept as text`() {
        val r = parse("""{"enabled":true,"corrections":[{"type":"SOMETHING_NEW","date":"2026-12-02","reason":"x","extra":1}]}""")
        assertEquals("SOMETHING_NEW", r.corrections.single().type)
    }

    @Test fun `an unknown source, state, warning and kind are kept as text, not an error`() {
        val r = parse(
            """{"enabled":true,"month":"2027-01","status":"ARCHIVED","version":1,
            "days":[{"date":"2027-01-02","source":"SATELLITE","workMin":10,"warnings":["SOMETHING_NEW"],"newField":{"a":1}}],
            "today":[{"kind":"OVERNIGHT","at":"2027-01-02T06:00:00Z","source":"ROBOT"}],
            "lastPunch":{"kind":"OVERNIGHT","at":"2027-01-02T06:00:00Z"},"nextAllowed":["TELEPORT"],"somethingElse":true}""",
        )
        assertTrue(r.enabled)
        assertEquals("ARCHIVED", r.status)
        assertEquals("SATELLITE", r.days.single().source)
        assertEquals(listOf("SOMETHING_NEW"), r.days.single().warnings)
        assertEquals("OVERNIGHT", r.today.single().kind)
        assertEquals(listOf("TELEPORT"), r.nextAllowed)
    }

    @Test fun `missing and null fields take their defaults`() {
        val r = parse("""{"enabled":true,"days":[{"date":"2026-12-01","source":null}],"totals":null,"lastPunch":null}""")
        assertEquals("", r.status)
        assertNull(r.days.single().source)
        assertEquals(0, r.days.single().workMin)
        assertNull(r.totals)
        assertNull(r.lastPunch)
        assertNull(r.info)
    }

    @Test fun `the absences of the month, and an older server without them`() {
        val r = parse(
            """{"enabled":true,"info":{"version":"v","absences":true},"days":[{"date":"2026-12-02","workMin":0,"absenceMin":468,
            "warnings":["ABSENCE_WITH_WORK"]}],"totals":{"absenceMin":468},
            "absences":[{"id":"a1","kind":"FERIE","fromDate":"2026-12-02","toDate":"2026-12-02","minutes":null,"status":"REQUESTED",
            "origin":"DRIVER","protocol":false},{"id":"a2","kind":"MATERNITA","fromDate":"2026-12-09","toDate":"2026-12-11","minutes":120,
            "status":"SOSPESA","origin":"OFFICE","protocol":true}],"ccnl":"LOGISTICA_TRASPORTO_MERCI"}""",
        )
        assertEquals("LOGISTICA_TRASPORTO_MERCI", r.ccnl)
        assertTrue(r.info!!.absences)
        assertEquals(468, r.days.single().absenceMin)
        assertEquals(468, r.totals?.absenceMin)
        val list = r.absences!!
        assertEquals(listOf("a1", "a2"), list.map { it.id })
        assertNull(list.first().minutes)
        assertEquals("a kind and a state of a newer server parse as text", "MATERNITA", list[1].kind)
        assertEquals("SOSPESA", list[1].status)
        assertTrue(list[1].protocol)
        val old = parse("""{"enabled":true,"info":{"version":"v"},"days":[{"date":"2026-12-02"}]}""")
        assertNull("no absences: no card, no operations", old.absences)
        assertNull("an older server says no contract: the general reminder", old.ccnl)
        assertFalse(old.info!!.absences)
        assertEquals(0, old.days.single().absenceMin)
    }

    @Test fun `the information says the company calculates business trips, an older server does not`() {
        val r = parse("""{"enabled":true,"info":{"version":"v","trasferte":true},"days":[]}""")
        assertTrue(r.info!!.trasferte)
        val old = parse("""{"enabled":true,"info":{"version":"v"},"days":[]}""")
        assertFalse("no field: no section", old.info!!.trasferte)
    }

    @Test fun `the information names the base, the text revision and the driver's own trasfertista flag`() {
        val r = parse("""{"enabled":true,"info":{"version":"t1:ab","trasferte":true,"base":"Milano, IT","textRev":1,"trasfertista":false},"days":[]}""")
        assertEquals("Milano, IT", r.info!!.base)
        assertEquals(1, r.info.textRev)
        assertEquals(false, r.info.trasfertista)
        val old = parse("""{"enabled":true,"info":{"version":"v"},"days":[]}""")
        assertNull("no base from an older server", old.info!!.base)
        assertEquals("an older server: revision 0, the text this app shows is newer", 0, old.info.textRev)
        assertNull(old.info.trasfertista)
    }

    @Test fun `the absence operations carry exactly the fields the strict server reads`() {
        val ops: List<SyncOpDto> = listOf(
            SyncOpDto.AbsenceRequest("o1", "PERMESSO", "2026-12-09", "2026-12-09", 90),
            SyncOpDto.AbsenceRequest("o2", "FERIE", "2026-12-09", "2026-12-11"),
            SyncOpDto.MalattiaNotice("o3", "MALATTIA", "2026-12-09", "2026-12-10", "PUC-123456"),
            SyncOpDto.MalattiaNotice("o4", "INFORTUNIO", "2026-12-09", "2026-12-09"),
            SyncOpDto.AbsenceCancel("o5", "a1"),
        )
        assertEquals(
            """{"ops":[{"type":"ABSENCE_REQUEST","opId":"o1","kind":"PERMESSO","fromDate":"2026-12-09","toDate":"2026-12-09","minutes":90},""" +
                """{"type":"ABSENCE_REQUEST","opId":"o2","kind":"FERIE","fromDate":"2026-12-09","toDate":"2026-12-11"},""" +
                """{"type":"MALATTIA_NOTICE","opId":"o3","kind":"MALATTIA","fromDate":"2026-12-09","toDate":"2026-12-10","protocol":"PUC-123456"},""" +
                """{"type":"MALATTIA_NOTICE","opId":"o4","kind":"INFORTUNIO","fromDate":"2026-12-09","toDate":"2026-12-09"},""" +
                """{"type":"ABSENCE_CANCEL","opId":"o5","absenceId":"a1"}]}""",
            RottaJson.encodeToString(SyncBody.serializer(), SyncBody(ops)),
        )
    }

    @Test fun `the operations carry exactly the fields the strict server reads`() {
        val ops: List<SyncOpDto> = listOf(
            SyncOpDto.ShiftPunch("o1", "START", "2026-12-04T06:00:00Z"),
            SyncOpDto.HoursInfoAck("o2", "2026-12", textRev = 1),
            SyncOpDto.MonthConfirm("o3", "2026-12", 3, otherEmployer = false),
            SyncOpDto.MonthConfirm("o5", "2026-12", 3, otherEmployer = true, otherWeeks = listOf(OtherWeekDto("2026-12-07", 450))),
            SyncOpDto.MonthDispute("o4", "2026-12", 3, "Manca il giovedì"),
        )
        val text = RottaJson.encodeToString(SyncBody.serializer(), SyncBody(ops))
        assertEquals(
            """{"ops":[{"type":"SHIFT_PUNCH","opId":"o1","kind":"START","at":"2026-12-04T06:00:00Z"},""" +
                """{"type":"HOURS_INFO_ACK","opId":"o2","version":"2026-12","textRev":1},""" +
                """{"type":"MONTH_CONFIRM","opId":"o3","month":"2026-12","version":3,"otherEmployer":false},""" +
                """{"type":"MONTH_CONFIRM","opId":"o5","month":"2026-12","version":3,"otherEmployer":true,"otherWeeks":[{"monday":"2026-12-07","minutes":450}]},""" +
                """{"type":"MONTH_DISPUTE","opId":"o4","month":"2026-12","version":3,"note":"Manca il giovedì"}]}""",
            text,
        )
    }
}
