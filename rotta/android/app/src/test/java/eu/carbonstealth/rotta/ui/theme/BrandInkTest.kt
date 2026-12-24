package eu.carbonstealth.rotta.ui.theme

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Letters on the company's colour are white or black, whichever reads better (android/SPEC inv. 42). */
class BrandInkTest {
    @Test fun `any colour gets letters of 4,5 to 1 or more`() {
        for (r in 0..255 step 17) for (g in 0..255 step 17) for (b in 0..255 step 17) {
            val c = Color(r, g, b)
            val ratio = BrandInk.ratio(c, BrandInk.on(c))
            assertTrue("#%02X%02X%02X → %.2f".format(r, g, b, ratio), ratio >= 4.5f)
        }
        assertEquals(Color.Black, BrandInk.on(Color(0xFFFFD400)))
        assertEquals(Color.White, BrandInk.on(Color(0xFF1A5FB4)))
    }

    @Test fun `only #RRGGBB is a colour and initials are the first letters of two words`() {
        assertEquals(Color(0xFF0B6E4F), BrandInk.parse("#0B6E4F"))
        assertNull(BrandInk.parse("blue"))
        assertNull(BrandInk.parse("#0B6E4"))
        assertNull(BrandInk.parse(null))
        assertEquals("TE", BrandInk.initials("Trasporti Esempio Srl"))
        assertEquals("AB", BrandInk.initials("Autolinee — Bianchi"))
    }
}
