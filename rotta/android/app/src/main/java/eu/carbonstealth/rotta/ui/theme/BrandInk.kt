package eu.carbonstealth.rotta.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import kotlin.math.max
import kotlin.math.min

/**
 * The company's colour (android/SPEC inv. 42) is only a background: the letters on it are white or black, whichever
 * reads better — never under 4.5:1 (WCAG AA). Everything else stays in the theme's colours.
 */
object BrandInk {
    private val HEX = Regex("^#[0-9A-Fa-f]{6}$")

    fun parse(hex: String?): Color? = hex?.takeIf { HEX.matches(it) }?.let { Color(0xFF000000 or it.substring(1).toLong(16)) }

    fun on(background: Color): Color =
        if (ratio(background, Color.White) >= ratio(background, Color.Black)) Color.White else Color.Black

    fun ratio(a: Color, b: Color): Float {
        val la = a.luminance() + 0.05f
        val lb = b.luminance() + 0.05f
        return max(la, lb) / min(la, lb)
    }

    /** The first letters of the first two words: "Trasporti Esempio Srl" → "TE". */
    fun initials(name: String): String = name.split(Regex("\\s+"))
        .map { w -> w.filter { it.isLetterOrDigit() } }
        .filter { it.isNotEmpty() }
        .take(2)
        .joinToString("") { it.take(1).uppercase() }
}
