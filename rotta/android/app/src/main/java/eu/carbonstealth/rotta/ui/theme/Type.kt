package eu.carbonstealth.rotta.ui.theme

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import eu.carbonstealth.rotta.R

/** Golos Text (OFL): one family for Latin and Cyrillic, so it, bg, en, ro and es-419 read the same. */
@OptIn(ExperimentalTextApi::class)
private fun golos(weight: Int) = Font(
    R.font.golos_text,
    FontWeight(weight),
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

val Golos = FontFamily(golos(400), golos(500), golos(600), golos(700), golos(800))

private val Symbols = FontFamily(Font(R.font.material_symbols))

/** The text styles of one theme; built once per palette, so reading a style allocates nothing. */
class TypeSet(c: RottaColors) {
    // Hyphens where the platform can (API 33+): long Bulgarian and Romanian words wrap cleanly.
    private fun style(size: TextUnit, weight: Int, line: TextUnit, color: Color, tracking: TextUnit = 0.em) =
        TextStyle(
            fontFamily = Golos, fontSize = size, fontWeight = FontWeight(weight), lineHeight = line, color = color,
            letterSpacing = tracking, hyphens = Hyphens.Auto, lineBreak = LineBreak.Paragraph,
        )

    val display = style(30.sp, 800, 34.sp, c.text, tracking = (-0.01).em)
    val title = style(24.sp, 800, 28.sp, c.text)
    val headline = style(18.sp, 700, 24.sp, c.text)
    val figure = style(22.sp, 800, 26.sp, c.text)
    val body = style(16.sp, 400, 22.sp, c.textMid)
    val bodyStrong = style(16.sp, 600, 22.sp, c.text)
    val label = style(15.sp, 700, 20.sp, c.text)
    val caption = style(13.sp, 400, 18.sp, c.textDim)
    val button = style(17.sp, 800, 22.sp, c.text)
}

/** The styles of the current theme ([Palette.colors]); screens read `RottaType.Body` as before. */
object RottaType {
    private val light by lazy { TypeSet(LightColors) }
    private val dark by lazy { TypeSet(DarkColors) }
    private val set: TypeSet get() = if (Palette.colors.isLight) light else dark

    val Display get() = set.display
    val Title get() = set.title
    val Headline get() = set.headline
    val Figure get() = set.figure
    val Body get() = set.body
    val BodyStrong get() = set.bodyStrong
    val Label get() = set.label
    val Caption get() = set.caption
    val Button get() = set.button
}

/** An icon from the Material Symbols font (never SVG — repo rule). Decorative unless [description] is set. */
@Composable
fun Glyph(icon: String, modifier: Modifier = Modifier, size: Dp = 24.dp, tint: Color = Palette.Text) {
    // Sized in dp: icons keep their size when the driver enlarges the text, so layouts hold at 200 %.
    val fontSize = with(LocalDensity.current) { size.toSp() }
    Text(
        text = icon,
        modifier = modifier.clearAndSetSemantics { },
        style = TextStyle(fontFamily = Symbols, fontSize = fontSize, lineHeight = fontSize, color = tint, textAlign = TextAlign.Center),
    )
}
