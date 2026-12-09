package eu.carbonstealth.rotta.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.max
import kotlin.math.min

/**
 * WCAG 2.1 AA in both themes (android/SPEC inv. 32): every text colour ≥ 4.5:1 on glass (blurred and the opaque
 * fallback below API 31) and on the dimmed map; the amber route ≥ 3:1 on the map (1.4.11).
 */
class ThemeContrastTest {
    private fun ratio(a: Color, b: Color): Float {
        val la = a.luminance() + 0.05f
        val lb = b.luminance() + 0.05f
        return max(la, lb) / min(la, lb)
    }

    /** What the glass blurs: the map averaged by area (blocks, roads, parks, water). */
    private fun blurredMap(c: RottaColors): Color {
        val parts = listOf(c.block to 0.55f, c.blockSoft to 0.15f, c.night to 0.05f, c.road to 0.12f, c.roadMajor to 0.05f, c.park to 0.05f, c.water to 0.03f)
        return Color(
            red = parts.sumOf { (col, w) -> (col.red * w).toDouble() }.toFloat(),
            green = parts.sumOf { (col, w) -> (col.green * w).toDouble() }.toFloat(),
            blue = parts.sumOf { (col, w) -> (col.blue * w).toDouble() }.toFloat(),
        )
    }

    private fun surfaces(c: RottaColors): List<Color> {
        val map = blurredMap(c)
        return c.glassFill.map { it.compositeOver(map) } +
            c.glassOpaque.map { it.compositeOver(c.night) } +
            c.well.compositeOver(c.glassFill.first().compositeOver(map)) +
            c.nightDeep.copy(alpha = 0.42f).compositeOver(map)
    }

    private fun textColours(c: RottaColors) = mapOf(
        "text" to c.text, "textMid" to c.textMid, "textDim" to c.textDim, "amberSoft" to c.amberSoft,
        "ice" to c.ice, "danger" to c.danger, "ok" to c.ok,
    )

    @Test fun `every text colour reaches 4,5 to 1 in both themes`() {
        for ((theme, c) in listOf("light" to LightColors, "dark" to DarkColors)) {
            for (surface in surfaces(c)) {
                for ((name, colour) in textColours(c)) {
                    val r = ratio(colour, surface)
                    assertTrue("$theme $name on $surface = $r", r >= 4.5f)
                }
            }
        }
    }

    @Test fun `the amber route and the primary button stay readable`() {
        for ((theme, c) in listOf("light" to LightColors, "dark" to DarkColors)) {
            for (ground in listOf(c.block, c.blockSoft, c.road, c.park, c.water)) {
                assertTrue("$theme amber on $ground", ratio(c.amber, ground) >= 3f)
            }
            assertTrue("$theme button text", ratio(c.onPrimary, c.sky) >= 4.5f && ratio(c.onPrimary, c.skyTop) >= 4.5f)
        }
    }

    @Test fun `light is the default and both palettes say which they are`() {
        assertEquals(LightColors, ThemeMode.LIGHT.resolve(systemDark = true))
        assertEquals(DarkColors, ThemeMode.DARK.resolve(systemDark = false))
        assertEquals(DarkColors, ThemeMode.SYSTEM.resolve(systemDark = true))
        assertEquals(LightColors, ThemeMode.SYSTEM.resolve(systemDark = false))
        assertTrue(LightColors.isLight && !DarkColors.isLight)
    }
}
