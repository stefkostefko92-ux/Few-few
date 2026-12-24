package eu.carbonstealth.rotta.core

import eu.carbonstealth.rotta.core.AbsenceKind.EX_FESTIVITA
import eu.carbonstealth.rotta.core.AbsenceKind.FERIE
import eu.carbonstealth.rotta.core.AbsenceKind.INFORTUNIO
import eu.carbonstealth.rotta.core.AbsenceKind.MALATTIA
import eu.carbonstealth.rotta.core.AbsenceKind.PERMESSO
import eu.carbonstealth.rotta.core.AbsenceRules.Problem.INVALID_PROTOCOL
import eu.carbonstealth.rotta.core.AbsenceRules.Problem.INVALID_RANGE
import eu.carbonstealth.rotta.core.AbsenceRules.Problem.MINUTES_NOT_ALLOWED
import eu.carbonstealth.rotta.core.AbsenceRules.Problem.PROTOCOL_NOT_ALLOWED
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate

/** The rules of an absence on the phone (android/SPEC inv. 49): the same limits the server answers CONFLICT to. */
class AbsenceRulesTest {
    private val d = LocalDate.of(2026, 12, 7)
    private fun problem(kind: AbsenceKind, to: LocalDate = d, minutes: Int? = null, protocol: String? = null) =
        AbsenceRules.problem(kind, d, to, minutes, protocol)

    @Test fun `the driver asks for leave and gives notice of sickness, an unknown kind is null`() {
        assertEquals(listOf(FERIE, PERMESSO, EX_FESTIVITA), AbsenceKind.REQUEST)
        assertEquals(listOf(MALATTIA, INFORTUNIO), AbsenceKind.NOTICE)
        assertEquals(AbsenceKind.CONGEDO, AbsenceKind.of("CONGEDO"))
        assertNull(AbsenceKind.of("MATERNITA"))
    }

    @Test fun `the end never precedes the start and the span is at most 366 days`() {
        assertNull(problem(FERIE))
        assertEquals(INVALID_RANGE, problem(FERIE, to = d.minusDays(1)))
        assertNull(problem(FERIE, to = d.plusDays(365)))
        assertEquals(INVALID_RANGE, problem(FERIE, to = d.plusDays(366)))
    }

    @Test fun `hours only for one day, 15 minutes to 10 hours, never for sickness or injury`() {
        assertNull(problem(PERMESSO, minutes = 15))
        assertNull(problem(PERMESSO, minutes = 600))
        assertEquals(MINUTES_NOT_ALLOWED, problem(PERMESSO, minutes = 14))
        assertEquals(MINUTES_NOT_ALLOWED, problem(PERMESSO, minutes = 601))
        assertEquals(MINUTES_NOT_ALLOWED, problem(PERMESSO, to = d.plusDays(1), minutes = 60))
        assertEquals(MINUTES_NOT_ALLOWED, problem(MALATTIA, minutes = 60))
    }

    @Test fun `the protocol only for sickness or injury, 4 to 30 letters, digits and hyphens`() {
        assertNull(problem(MALATTIA, protocol = "PUC-123456"))
        assertNull(problem(INFORTUNIO, protocol = "ABCD"))
        assertEquals(PROTOCOL_NOT_ALLOWED, problem(FERIE, protocol = "PUC-123456"))
        assertEquals(INVALID_PROTOCOL, problem(MALATTIA, protocol = "abc"))
        assertEquals(INVALID_PROTOCOL, problem(MALATTIA, protocol = "PUC 123"))
        assertEquals(INVALID_PROTOCOL, problem(MALATTIA, protocol = "x".repeat(31)))
        assertEquals("no room for a diagnosis", INVALID_PROTOCOL, problem(MALATTIA, protocol = "influenza,febbre"))
    }

    @Test fun `part-day hours as decimal or h-mm, like the office`() {
        assertEquals(90, AbsenceRules.partMinutes("1,5"))
        assertEquals(75, AbsenceRules.partMinutes("1.25"))
        assertEquals(150, AbsenceRules.partMinutes("2:30"))
        assertEquals(15, AbsenceRules.partMinutes(" 0,25 "))
        assertEquals(600, AbsenceRules.partMinutes("10"))
        listOf("0,1", "10:30", "1:75", "abc", "", "-1").forEach { assertNull(it, AbsenceRules.partMinutes(it)) }
    }

    @Test fun `the reminder follows the kind and the contract`() {
        assertEquals(AbsenceRules.NoticeReminder.SICKNESS_LOGISTICA, AbsenceRules.noticeReminder(MALATTIA, logistica = true))
        assertEquals("the 4 hours are CCNL Logistica's only", AbsenceRules.NoticeReminder.GENERIC, AbsenceRules.noticeReminder(MALATTIA, logistica = false))
        assertEquals("an injury is told at once under any contract", AbsenceRules.NoticeReminder.INJURY, AbsenceRules.noticeReminder(INFORTUNIO, logistica = true))
        assertEquals(AbsenceRules.NoticeReminder.INJURY, AbsenceRules.noticeReminder(INFORTUNIO, logistica = false))
        assertEquals(AbsenceRules.NoticeReminder.GENERIC, AbsenceRules.noticeReminder(FERIE, logistica = true))
    }

    @Test fun `the days move from 60 back to 366 ahead and the end follows the start`() {
        val today = LocalDate.of(2026, 12, 4)
        val start = AbsenceSpan.of(today)
        assertEquals(AbsenceSpan(today, today), start)
        val later = start.moveFrom(3, today)
        assertEquals("the end is never before the start", AbsenceSpan(today.plusDays(3), today.plusDays(3)), later)
        assertEquals(today.plusDays(5), later.moveTo(2, today).to)
        assertEquals(today.plusDays(3), later.moveTo(-5, today).to)
        var back = start
        repeat(100) { back = back.moveFrom(-1, today) }
        assertEquals(today.minusDays(60), back.from)
        var ahead = start
        repeat(400) { ahead = ahead.moveTo(1, today) }
        assertEquals("366 days at most", today.plusDays(365), ahead.to)
        assertEquals("the end goes with a start moved back", today.minusDays(1).plusDays(365), ahead.moveFrom(-1, today).to)
        var far = start
        repeat(400) { far = far.moveFrom(1, today) }
        assertEquals(AbsenceSpan(today.plusDays(366), today.plusDays(366)), far)
        assertEquals(true, start.oneDay)
        assertEquals(false, start.moveTo(1, today).oneDay)
    }
}
