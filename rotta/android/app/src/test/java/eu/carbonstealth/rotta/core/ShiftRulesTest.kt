package eu.carbonstealth.rotta.core

import eu.carbonstealth.rotta.core.ShiftKind.BREAK_END
import eu.carbonstealth.rotta.core.ShiftKind.BREAK_START
import eu.carbonstealth.rotta.core.ShiftKind.END
import eu.carbonstealth.rotta.core.ShiftKind.START
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The order of the punches (android/SPEC inv. 48): the same the server keeps and answers CONFLICT to. */
class ShiftRulesTest {
    @Test fun `no shift offers only the start`() {
        assertEquals(listOf(START), ShiftRules.next(null, emptyList()))
    }

    @Test fun `after the start or the end of a break the driver may pause or end`() {
        assertEquals(listOf(BREAK_START, END), ShiftRules.next("START", emptyList()))
        assertEquals(listOf(BREAK_START, END), ShiftRules.next("BREAK_END", emptyList()))
    }

    @Test fun `after a break started only the end of the break is offered`() {
        assertEquals(listOf(BREAK_END), ShiftRules.next("BREAK_START", emptyList()))
    }

    @Test fun `after the end a new shift may start`() {
        assertEquals(listOf(START), ShiftRules.next("END", emptyList()))
    }

    @Test fun `punches still in the queue count after the server's last one`() {
        assertEquals(listOf(BREAK_START, END), ShiftRules.next(null, listOf("START")))
        assertEquals(listOf(BREAK_END), ShiftRules.next("START", listOf("BREAK_START")))
        assertEquals(listOf(START), ShiftRules.next("START", listOf("END")))
        assertEquals(listOf(BREAK_START, END), ShiftRules.next("END", listOf("START", "BREAK_START", "BREAK_END")))
    }

    @Test fun `a kind of a newer server offers nothing instead of a guess`() {
        assertEquals(emptyList<ShiftKind>(), ShiftRules.next("OVERNIGHT", emptyList()))
        assertEquals(emptyList<ShiftKind>(), ShiftRules.next("START", listOf("OVERNIGHT")))
    }

    @Test fun `the reminder asks only for a trip under way, with nothing punched and no shift left open`() {
        assertTrue(ShiftRules.reminderDue(true, 0, null, emptyList()))
        assertTrue(ShiftRules.reminderDue(true, 0, "END", emptyList()))
        assertFalse(ShiftRules.reminderDue(false, 0, null, emptyList()))
        assertFalse(ShiftRules.reminderDue(true, 1, "START", emptyList()))
        assertFalse(ShiftRules.reminderDue(true, 0, "END", listOf("START")))
        assertFalse(ShiftRules.reminderDue(true, 0, "START", emptyList()))
    }

    @Test fun `months are the company's days in Rome and only YYYY-MM is accepted`() {
        // 23:30 UTC on 30 November is already 1 December in Rome.
        val ms = java.time.Instant.parse("2026-11-30T23:30:00Z").toEpochMilli()
        assertEquals(java.time.YearMonth.of(2026, 12), HoursMonths.at(ms))
        assertEquals(java.time.YearMonth.of(2026, 12), HoursMonths.parse("2026-12"))
        assertEquals(null, HoursMonths.parse("2026-13"))
        assertEquals(null, HoursMonths.parse("../2026-12"))
        assertEquals("7:05", hoursMinutes(425))
        assertEquals("0:00", hoursMinutes(-5))
    }

    @Test fun `a punch is today's only on the same day in Rome`() {
        val now = java.time.Instant.parse("2026-12-05T07:00:00Z").toEpochMilli()
        assertTrue(HoursMonths.sameDay("2026-12-04T23:30:00.000Z", now))
        assertFalse(HoursMonths.sameDay("2026-12-04T22:30:00.000Z", now))
        assertFalse(HoursMonths.sameDay("not a time", now))
    }
}
