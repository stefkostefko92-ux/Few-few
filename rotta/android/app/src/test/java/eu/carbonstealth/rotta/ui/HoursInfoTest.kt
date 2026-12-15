package eu.carbonstealth.rotta.ui

import eu.carbonstealth.rotta.ui.hours.sinceLabel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Locale

/** The day the disciplinary use applies from (android/SPEC inv. 48): shown in the driver's language, never invented. */
class HoursInfoTest {
    @Test fun `the day from the server in the driver's language`() {
        assertEquals("1 dicembre 2026", sinceLabel("2026-12-01", Locale.ITALIAN))
        assertEquals("December 1, 2026", sinceLabel("2026-12-01", Locale.US))
    }

    @Test fun `no day or a day this version cannot read — nothing is shown`() {
        assertNull(sinceLabel(null, Locale.ITALIAN))
        assertNull(sinceLabel("1 dicembre", Locale.ITALIAN))
    }
}
