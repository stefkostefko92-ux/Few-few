package eu.carbonstealth.rotta.ui.hours

import eu.carbonstealth.rotta.data.ABSENCE_CANCEL
import eu.carbonstealth.rotta.data.ABSENCE_REQUEST
import eu.carbonstealth.rotta.data.AbsencePayload
import eu.carbonstealth.rotta.data.MALATTIA_NOTICE
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.net.AbsenceDto
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.RottaJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

/** What the „Assenze“ card draws (android/SPEC inv. 49): the server's rows, the queued ones, what can be done. */
class AbsencesUiTest {
    private val december = YearMonth.of(2026, 12)
    private val now = Instant.parse("2026-12-05T07:00:00Z").toEpochMilli()
    private val info = HoursInfoDto(version = "v1", acknowledged = true, controller = "Trasporti Esempio Srl", absences = true)

    private fun snapshot(list: List<AbsenceDto>?, read: Boolean = true, ccnl: String? = "LOGISTICA_TRASPORTO_MERCI") = HoursResponse(
        enabled = true, punches = true, info = info.copy(acknowledged = read), month = "2026-12", status = "OPEN", absences = list, ccnl = ccnl,
    )

    private fun row(id: String, kind: String, status: String, origin: String = "DRIVER", from: String = "2026-12-09", to: String = from) =
        AbsenceDto(id = id, kind = kind, fromDate = from, toDate = to, status = status, origin = origin)

    private fun queued(type: String, p: AbsencePayload, seq: Long) = OutboxOp(
        seq = seq, opId = "op$seq", type = type, stopId = "", outcomeCode = null, note = null, collectedCents = null, barcode = null,
        at = now, payload = RottaJson.encodeToString(AbsencePayload.serializer(), p),
    )

    private fun build(month: YearMonth = december, s: HoursResponse?, pending: List<OutboxOp> = emptyList()) =
        HoursUiBuilder.build(month, december, s, pending, null, false, now).absences

    @Test fun `without absences in the answer there is no card`() {
        assertNull(build(s = snapshot(null)))
        assertNull(build(s = null))
    }

    @Test fun `each state is named, a sickness given from the phone is communicated, not approved`() {
        val ui = build(
            s = snapshot(
                listOf(
                    row("a1", "FERIE", "REQUESTED"),
                    row("a2", "FERIE", "APPROVED"),
                    row("a3", "MALATTIA", "APPROVED"),
                    row("a4", "MALATTIA", "APPROVED", origin = "OFFICE"),
                    row("a5", "PERMESSO", "REJECTED"),
                    row("a6", "FERIE", "CANCELLED"),
                    row("a7", "MATERNITA", "SOSPESA"),
                ),
            ),
        )!!
        assertEquals(
            listOf(
                AbsenceState.REQUESTED, AbsenceState.APPROVED, AbsenceState.COMMUNICATED, AbsenceState.APPROVED,
                AbsenceState.REJECTED, AbsenceState.CANCELLED, AbsenceState.OTHER,
            ),
            ui.rows.map { it.state },
        )
        assertEquals("only a request still waiting can be cancelled", listOf("a1"), ui.rows.filter { it.cancellable }.map { it.id })
        assertEquals("a kind of a newer server stays as it came", "MATERNITA", ui.rows.last().kind)
        assertEquals(LocalDate.of(2026, 12, 9), ui.rows.first().from)
    }

    @Test fun `the queued records show as to be sent, and a queued cancel closes the button`() {
        val pending = listOf(
            queued(ABSENCE_REQUEST, AbsencePayload(kind = "PERMESSO", fromDate = "2026-12-15", toDate = "2026-12-15", minutes = 90), 1),
            queued(MALATTIA_NOTICE, AbsencePayload(kind = "MALATTIA", fromDate = "2027-01-04", toDate = "2027-01-05", protocol = "PUC-1"), 2),
            queued(ABSENCE_REQUEST, AbsencePayload(kind = "FERIE", fromDate = "2026-10-01", toDate = "2026-10-02"), 3),
            queued(ABSENCE_CANCEL, AbsencePayload(absenceId = "a1"), 4),
        )
        val ui = build(s = snapshot(listOf(row("a1", "FERIE", "REQUESTED"))), pending = pending)!!
        val a1 = ui.rows.single { it.id == "a1" }
        assertFalse(a1.cancellable)
        assertTrue(a1.cancelQueued)
        val queuedRows = ui.rows.filter { it.state == AbsenceState.QUEUED }
        assertEquals("this month and the next ones, not an old month", listOf("PERMESSO", "MALATTIA"), queuedRows.map { it.kind })
        assertEquals(90, queuedRows.first().minutes)
        assertTrue("the protocol is said, never shown", queuedRows.last().protocol)
        assertTrue(queuedRows.none { it.cancellable })
    }

    @Test fun `the contract of the company picks the sickness reminder`() {
        assertTrue(build(s = snapshot(emptyList()))!!.logistica)
        assertFalse(build(s = snapshot(emptyList(), ccnl = "CUSTOM"))!!.logistica)
        assertFalse("an older server says nothing: no CCNL article is quoted", build(s = snapshot(emptyList(), ccnl = null))!!.logistica)
    }

    @Test fun `new records only on the current month and after Ho letto`() {
        assertTrue(build(s = snapshot(emptyList()))!!.canAdd)
        assertFalse(build(s = snapshot(emptyList(), read = false))!!.canAdd)
        assertFalse(build(month = december.minusMonths(1), s = snapshot(emptyList()))!!.canAdd)
    }
}
