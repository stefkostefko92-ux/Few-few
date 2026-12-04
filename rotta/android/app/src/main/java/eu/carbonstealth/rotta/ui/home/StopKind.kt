package eu.carbonstealth.rotta.ui.home

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.components.AmberChip
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/**
 * The three kinds of stop and how the driver tells them apart (android/SPEC inv. 46): an icon and a word, the
 * colour only as a third cue. „Rientro in sede“ is the company's base at the end of the trip (server inv. 89).
 */
enum class StopKind(val icon: String, @param:StringRes val label: Int) {
    PICKUP(Icons.Outbox, R.string.kind_pickup),
    DELIVERY(Icons.MoveToInbox, R.string.kind_delivery),
    RETURN(Icons.Warehouse, R.string.kind_return),
    ;

    companion object {
        /** A kind a newer server knows and this app does not shows as a delivery. */
        fun of(kind: String): StopKind = entries.firstOrNull { it.name == kind } ?: DELIVERY
    }
}

private val StopKind.tint: Color
    @Composable get() = when (this) {
        StopKind.PICKUP -> Palette.AmberSoft
        StopKind.DELIVERY -> Palette.Ice
        StopKind.RETURN -> Palette.Ok
    }

/** The kind as a chip, on top of the stop's detail. */
@Composable
fun KindChip(kind: String) {
    val k = StopKind.of(kind)
    AmberChip(stringResource(k.label), k.icon)
}

/** The kind as a picture in the list of „Fermate“: the icon in a tinted tile and the word under it. */
@Composable
fun KindTile(kind: String, modifier: Modifier = Modifier) {
    val k = StopKind.of(kind)
    val shape = RoundedCornerShape(14.dp)
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(
            Modifier.size(44.dp).clip(shape).background(k.tint.copy(alpha = 0.16f)).border(1.dp, k.tint.copy(alpha = 0.45f), shape),
            contentAlignment = Alignment.Center,
        ) {
            Glyph(k.icon, size = 24.dp, tint = k.tint)
        }
        Text(stringResource(k.label), style = RottaType.Caption.copy(color = Palette.Text), textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** The kind on a line of its own, for large text: the tinted icon and the word beside it, free to wrap. */
@Composable
fun KindLine(kind: String, modifier: Modifier = Modifier) {
    val k = StopKind.of(kind)
    val shape = RoundedCornerShape(10.dp)
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(32.dp).clip(shape).background(k.tint.copy(alpha = 0.16f)).border(1.dp, k.tint.copy(alpha = 0.45f), shape),
            contentAlignment = Alignment.Center,
        ) {
            Glyph(k.icon, size = 20.dp, tint = k.tint)
        }
        Text(stringResource(k.label), style = RottaType.Caption.copy(color = Palette.Text))
    }
}
