package eu.carbonstealth.rotta.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.glass

private val SkyFill = Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky))

/**
 * The one action that matters on a screen: sky gradient, dark label, 64 dp. A short confirm tap answers it, so a
 * driver with gloves or in the sun feels that it went through; the phone's own touch-feedback setting still decides.
 */
@Composable
fun PrimaryButton(text: String, icon: String?, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, height: Dp = 64.dp) {
    val shape = RoundedCornerShape(height / 2)
    val haptics = LocalHapticFeedback.current
    Row(
        modifier
            .heightIn(min = height)
            .shadow(if (enabled) 14.dp else 0.dp, shape, ambientColor = Palette.Sky, spotColor = Palette.Sky)
            .clip(shape)
            .background(if (enabled) SkyFill else Brush.verticalGradient(listOf(Palette.Mute, Palette.Mute)))
            .border(1.dp, Color.White.copy(alpha = 0.55f), shape)
            .clickable(enabled = enabled, role = Role.Button) {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onClick()
            }
            .padding(horizontal = 20.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Glyph(icon, size = 24.dp, tint = Palette.OnPrimary)
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = RottaType.Button.copy(color = Palette.OnPrimary), textAlign = TextAlign.Center)
    }
}

/** Secondary action on glass. */
@Composable
fun GlassButton(text: String, icon: String?, onClick: () -> Unit, modifier: Modifier = Modifier, iconTint: Color = Palette.Text, height: Dp = 56.dp) {
    val shape = RoundedCornerShape(height / 2)
    Row(
        modifier
            .heightIn(min = height)
            .glass(shape, LocalBackdrop.current, shadow = 10.dp)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Glyph(icon, size = 22.dp, tint = iconTint)
            Spacer(Modifier.width(8.dp))
        }
        // The label is the only thing the button says: it wraps at 200 % text instead of losing words.
        Text(text, style = RottaType.Label.copy(fontSize = RottaType.Button.fontSize), textAlign = TextAlign.Center)
    }
}

/** A quiet button inside a glass panel: icon over label, or icon beside label when [horizontal]. */
@Composable
fun TileButton(text: String, icon: String, onClick: () -> Unit, modifier: Modifier = Modifier, iconTint: Color = Palette.Ice, horizontal: Boolean = false) {
    val shape = RoundedCornerShape(22.dp)
    val label = RottaType.Caption.copy(color = Palette.Text, fontWeight = RottaType.Label.fontWeight)
    Box(
        modifier
            .defaultMinSize(minHeight = if (horizontal) 56.dp else 64.dp)
            .clip(shape)
            .background(Palette.WellSoft)
            .border(BorderStroke(1.dp, Palette.Hairline), shape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 10.dp, horizontal = if (horizontal) 16.dp else 8.dp),
        contentAlignment = if (horizontal) Alignment.CenterStart else Alignment.Center,
    ) {
        if (horizontal) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(icon, size = 24.dp, tint = iconTint)
                Spacer(Modifier.width(12.dp))
                Text(text, style = label.copy(fontSize = RottaType.Label.fontSize))
            }
        } else {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Glyph(icon, size = 24.dp, tint = iconTint)
                Spacer(Modifier.size(4.dp))
                Text(text, style = label, textAlign = TextAlign.Center)
            }
        }
    }
}

/**
 * Side by side while every item gets at least [minItemWidth] (scaled with the driver's text size); otherwise
 * stacked full width. Small phones and 200 % text never break words in the middle (android/SPEC inv. 26).
 */
@Composable
fun ResponsiveGroup(
    items: Int,
    minItemWidth: Dp,
    modifier: Modifier = Modifier,
    spacing: Dp = 8.dp,
    content: @Composable (itemModifier: Modifier, stacked: Boolean) -> Unit,
) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val scale = LocalDensity.current.fontScale.coerceAtLeast(1f)
        val fits = (maxWidth - spacing * (items - 1)) / items >= minItemWidth * scale
        if (fits) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(spacing)) { content(Modifier.weight(1f), false) }
        } else {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(spacing)) { content(Modifier.fillMaxWidth(), true) }
        }
    }
}

/** Fades the map into night under floating bottom bars, so their text stays readable over content. */
fun Modifier.bottomScrim(): Modifier = background(
    Brush.verticalGradient(0f to Color.Transparent, 0.3f to Palette.NightDeep.copy(alpha = 0.82f), 1f to Palette.NightDeep.copy(alpha = 0.94f)),
)

/** Round glass button for the top bar (back, profile). */
@Composable
fun CircleGlassButton(icon: String?, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, text: String? = null) {
    Box(
        modifier
            .size(48.dp)
            .glass(CircleShape, LocalBackdrop.current, shadow = 8.dp)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        if (icon != null) Glyph(icon, size = 24.dp) else Text(text.orEmpty(), style = RottaType.Label)
    }
}

/** Amber chip for the kind of stop and other "attention" facts. */
@Composable
fun AmberChip(text: String, icon: String?, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(15.dp)
    Row(
        modifier
            .heightIn(min = 30.dp)
            .clip(shape)
            .background(Palette.Amber.copy(alpha = 0.16f))
            .border(1.dp, Palette.Amber.copy(alpha = 0.45f), shape)
            .padding(start = 8.dp, end = 12.dp, top = 3.dp, bottom = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Glyph(icon, size = 18.dp, tint = Palette.AmberSoft)
            Spacer(Modifier.width(6.dp))
        }
        Text(text, style = RottaType.Label.copy(fontSize = RottaType.Caption.fontSize, color = Palette.AmberSoft))
    }
}

/** The live dot: amber and glowing while the position is shared, grey otherwise (state also in text). */
@Composable
fun LiveDot(live: Boolean, modifier: Modifier = Modifier, size: Dp = 12.dp) {
    Box(
        modifier
            .size(size)
            .shadow(if (live) 10.dp else 0.dp, CircleShape, ambientColor = Palette.Amber, spotColor = Palette.Amber)
            .clip(CircleShape)
            .background(if (live) Palette.Amber else Palette.Mute),
    )
}

/** One of a few exclusive options (theme, outcome): sky when chosen, a quiet well otherwise. */
@Composable
fun ChoiceChip(text: String, icon: String?, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(22.dp)
    Row(
        modifier.heightIn(min = 48.dp).clip(shape)
            .background(if (selected) Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)) else SolidColor(Palette.WellSoft))
            .border(1.dp, if (selected) Color.White.copy(alpha = 0.6f) else Palette.Hairline, shape)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        val tint = if (selected) Palette.OnPrimary else Palette.Text
        if (icon != null) Glyph(icon, size = 20.dp, tint = tint)
        Text(text, style = RottaType.Label.copy(color = tint), maxLines = 2)
    }
}
