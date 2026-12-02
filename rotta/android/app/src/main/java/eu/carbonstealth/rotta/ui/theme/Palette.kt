package eu.carbonstealth.rotta.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color

/**
 * One theme: the map, the accents, the text and the glass surfaces. Both palettes have the same keys and pass
 * WCAG 2.1 AA on glass and map (android/SPEC inv. 32; ThemeContrastTest).
 */
@Immutable
data class RottaColors(
    val isLight: Boolean,
    // The map under every screen.
    val night: Color,
    val nightDeep: Color,
    val block: Color,
    val blockSoft: Color,
    val road: Color,
    val roadMajor: Color,
    val park: Color,
    val water: Color,
    // Amber is "live", sky is "act".
    val amber: Color,
    val amberSoft: Color,
    val sky: Color,
    val skyTop: Color,
    val ice: Color,
    // Text.
    val text: Color,
    val textMid: Color,
    val textDim: Color,
    val mute: Color,
    val onPrimary: Color,
    val focus: Color,
    val danger: Color,
    val ok: Color,
    // Glass: three gradient stops over the blurred map, three opaque stops below API 31.
    val glassFill: List<Color>,
    val glassOpaque: List<Color>,
    val glassRim: Color,
    val shadow: Color,
    /** Input wells, progress tracks, unselected chips. */
    val well: Color,
    val wellSoft: Color,
    /** Hairline borders on wells and chips. */
    val hairline: Color,
    /** The selected tab, the avatar. */
    val selected: Color,
)

/** Night cab, amber for "live", sky for actions — the original liquid glass (Design artifact, 2026-12-01). */
val DarkColors = RottaColors(
    isLight = false,
    night = Color(0xFF0C1923),
    nightDeep = Color(0xFF07111A),
    block = Color(0xFF13283A),
    blockSoft = Color(0xFF102231),
    road = Color(0xFF1E3A52),
    roadMajor = Color(0xFF2A4D6A),
    park = Color(0xFF12302E),
    water = Color(0xFF0E2A44),
    amber = Color(0xFFFFB547),
    amberSoft = Color(0xFFFFD08A),
    sky = Color(0xFF4DA3FF),
    skyTop = Color(0xFF8CC6FF),
    ice = Color(0xFF9EDBFF),
    text = Color(0xFFF2F6FA),
    textMid = Color(0xFFC9D5E0),
    textDim = Color(0xFFC3CFDA),
    mute = Color(0xFF8A9AAA),
    onPrimary = Color(0xFF04101C),
    focus = Color(0xFFFFD68A),
    danger = Color(0xFFFFB4A9),
    ok = Color(0xFF7FE3B0),
    glassFill = listOf(Color.White.copy(alpha = 0.20f), Color.White.copy(alpha = 0.07f), Color.White.copy(alpha = 0.11f)),
    glassOpaque = listOf(Color(0xF02A4054), Color(0xF016293A), Color(0xF01C3144)),
    glassRim = Color.White.copy(alpha = 0.26f),
    shadow = Color(0xFF020810).copy(alpha = 0.55f),
    well = Color(0x66040C14),
    wellSoft = Color(0x4D040C14),
    hairline = Color.White.copy(alpha = 0.16f),
    selected = Color.White.copy(alpha = 0.18f),
)

/**
 * Day: a light street map with white roads, frosted white glass and ink text. The default (owner, 2026-12-02).
 * Amber turns to a deeper ochre so the route still reads on a light map (≥ 3:1).
 */
val LightColors = RottaColors(
    isLight = true,
    night = Color(0xFFEEF2F5),
    nightDeep = Color(0xFFE2E8EE),
    block = Color(0xFFD8E0E7),
    blockSoft = Color(0xFFE1E7EC),
    road = Color(0xFFFFFFFF),
    roadMajor = Color(0xFFFFFFFF),
    park = Color(0xFFD3E6D5),
    water = Color(0xFFC4DAEE),
    amber = Color(0xFFB35F00),
    amberSoft = Color(0xFF8A5200),
    sky = Color(0xFF4DA3FF),
    skyTop = Color(0xFF8CC6FF),
    ice = Color(0xFF0B5C94),
    text = Color(0xFF0D1B2A),
    textMid = Color(0xFF2B3F53),
    textDim = Color(0xFF3D5266),
    mute = Color(0xFFA7B4C0),
    onPrimary = Color(0xFF04101C),
    focus = Color(0xFFB35F00),
    danger = Color(0xFFB3261E),
    ok = Color(0xFF17703F),
    glassFill = listOf(Color.White.copy(alpha = 0.72f), Color.White.copy(alpha = 0.55f), Color.White.copy(alpha = 0.62f)),
    glassOpaque = listOf(Color(0xF5F9FBFD), Color(0xF5EEF3F7), Color(0xF5F2F6F9)),
    glassRim = Color.White.copy(alpha = 0.85f),
    shadow = Color(0xFF1B3550).copy(alpha = 0.22f),
    well = Color(0xB3FFFFFF),
    wellSoft = Color(0x80FFFFFF),
    hairline = Color(0xFF0D1B2A).copy(alpha = 0.12f),
    selected = Color(0xFF4DA3FF).copy(alpha = 0.16f),
)

/** What the driver picked in „Aspetto“; light unless chosen otherwise (android/SPEC inv. 32). */
enum class ThemeMode {
    LIGHT, DARK, SYSTEM;

    fun resolve(systemDark: Boolean): RottaColors = when (this) {
        LIGHT -> LightColors
        DARK -> DarkColors
        SYSTEM -> if (systemDark) DarkColors else LightColors
    }

    companion object {
        fun of(name: String?): ThemeMode = entries.firstOrNull { it.name == name } ?: LIGHT
    }
}

/**
 * The current theme. Snapshot state, so composables and Canvas drawing that read it redraw when it changes;
 * the activity sets it from the driver's choice. Same names as before the light theme, so screens read
 * `Palette.Text` as they always did.
 */
object Palette {
    // Dark until every screen reads its surfaces from the palette; the activity then picks ThemeMode (inv. 32).
    var colors: RottaColors by mutableStateOf(DarkColors)

    val Night get() = colors.night
    val NightDeep get() = colors.nightDeep
    val Block get() = colors.block
    val BlockSoft get() = colors.blockSoft
    val Road get() = colors.road
    val RoadMajor get() = colors.roadMajor
    val Park get() = colors.park
    val Water get() = colors.water
    val Amber get() = colors.amber
    val AmberSoft get() = colors.amberSoft
    val Sky get() = colors.sky
    val SkyTop get() = colors.skyTop
    val Ice get() = colors.ice
    val Text get() = colors.text
    val TextMid get() = colors.textMid
    val TextDim get() = colors.textDim
    val Mute get() = colors.mute
    val OnPrimary get() = colors.onPrimary
    val Focus get() = colors.focus
    val Danger get() = colors.danger
    val Ok get() = colors.ok
    val Well get() = colors.well
    val WellSoft get() = colors.wellSoft
    val Hairline get() = colors.hairline
    val Selected get() = colors.selected
}
