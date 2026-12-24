package eu.carbonstealth.rotta.ui

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

/** „m di pianale“ (server inv. 86): tenths of a metre, shown the way the driver's language writes numbers. */
class UiFormatMetresTest {
    private val it = Locale.ITALIAN
    private val en = Locale.ENGLISH

    @Test fun `whole metres have no decimals`() {
        assertEquals("6", UiFormat.metres(60, it))
        assertEquals("10", UiFormat.metres(100, it))
        assertEquals("13", UiFormat.metres(130, en))
    }

    @Test fun `tenths use the decimal separator of the language`() {
        assertEquals("4,8", UiFormat.metres(48, it))
        assertEquals("4.8", UiFormat.metres(48, en))
        assertEquals("0,5", UiFormat.metres(5, it))
        assertEquals("13,6", UiFormat.metres(136, Locale.forLanguageTag("bg")))
    }
}
