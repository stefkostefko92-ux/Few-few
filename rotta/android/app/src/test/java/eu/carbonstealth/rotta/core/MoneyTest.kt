package eu.carbonstealth.rotta.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** android/SPEC inv. 10: cents as Long, no Double anywhere, server cap 5 000 000. */
class MoneyTest {
    @Test fun `Italian, Bulgarian and Romanian formats`() {
        assertEquals(125_000L, Money.parseCents("1.250,00"))
        assertEquals(125_000L, Money.parseCents("1 250,00"))
        assertEquals(125_000L, Money.parseCents("1 250,00"))
        assertEquals(125_050L, Money.parseCents("1250,5"))
    }

    @Test fun `English and Mexican formats`() {
        assertEquals(125_000L, Money.parseCents("1,250.00"))
        assertEquals(125_099L, Money.parseCents("1250.99"))
    }

    @Test fun `whole amounts and the euro sign`() {
        assertEquals(125_000L, Money.parseCents("1250"))
        assertEquals(125_000L, Money.parseCents("€ 1.250"))
        assertEquals(0L, Money.parseCents("0"))
    }

    @Test fun `three digits after the only separator are thousands`() {
        assertEquals(1_250_000L, Money.parseCents("12.500"))
        assertEquals(1_250_000L, Money.parseCents("12,500"))
    }

    @Test fun `refuses bad grouping, negatives, garbage and over the cap`() {
        assertNull(Money.parseCents("12,5.5"))
        assertNull(Money.parseCents("1.2345,00"))
        assertNull(Money.parseCents("-10"))
        assertNull(Money.parseCents("abc"))
        assertNull(Money.parseCents(""))
        assertNull(Money.parseCents("50000,01"))
        assertEquals(5_000_000L, Money.parseCents("50.000,00"))
        assertNull(Money.parseCents("9".repeat(40)))
    }

    @Test fun `formats with the locale and without floating point`() {
        assertEquals("1.250,00", Money.formatAmount(125_000L, java.util.Locale.ITALIAN))
        assertEquals("1,250.00", Money.formatAmount(125_000L, java.util.Locale.ENGLISH))
        assertEquals("0,05", Money.formatAmount(5L, java.util.Locale.ITALIAN))
    }
}
