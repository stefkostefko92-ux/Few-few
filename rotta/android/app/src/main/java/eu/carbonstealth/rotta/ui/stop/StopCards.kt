package eu.carbonstealth.rotta.ui.stop

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.RETURN_KIND
import eu.carbonstealth.rotta.data.ParcelEntity
import eu.carbonstealth.rotta.data.StopNeed
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** A section of the stop detail: an icon, a heading and its lines (android/SPEC inv. 47). */
@Composable
internal fun DetailCard(icon: String, title: String, tint: Color = Palette.Ice, content: @Composable ColumnScope.() -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.Top) {
            Glyph(icon, size = 22.dp, tint = tint, modifier = Modifier.padding(top = 1.dp))
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, style = RottaType.Caption, modifier = Modifier.semantics { heading() })
                content()
            }
        }
    }
}

/** „Luogo di scarico“ / „Luogo di carico“: who and where. */
@Composable
internal fun PlaceCard(stop: StopView) {
    val title = when (stop.kind) {
        "PICKUP" -> R.string.place_load
        RETURN_KIND -> R.string.place_return
        else -> R.string.place_unload
    }
    DetailCard(Icons.PinDrop, stringResource(title)) {
        Text(stop.name, style = RottaType.BodyStrong)
        Text(UiFormat.address(stop), style = RottaType.Body.copy(color = Palette.Text))
    }
}

/** „Orari“: the customer's window; a delay has its own card under it (DelayCard). */
@Composable
internal fun TimesCard(stop: StopView) {
    DetailCard(Icons.Schedule, stringResource(R.string.times_title), tint = Palette.AmberSoft) {
        Text(UiFormat.window(LocalResources.current, stop), style = RottaType.BodyStrong)
        Text(stringResource(R.string.window_caption), style = RottaType.Caption)
    }
}

/** „Caratteristiche“ as a list of ticks, in the server's order; nothing when the place needs nothing. */
@Composable
internal fun NeedsCard(needs: List<StopNeed>) {
    if (needs.isEmpty()) return
    DetailCard(Icons.Rule, stringResource(R.string.needs_title)) {
        needs.forEach { need ->
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                Glyph(Icons.CheckCircle, size = 20.dp, tint = Palette.Ok)
                Spacer(Modifier.width(10.dp))
                Text(stringResource(needLabel(need)), style = RottaType.Body.copy(color = Palette.Text))
            }
        }
    }
}

internal fun needLabel(need: StopNeed): Int = when (need) {
    StopNeed.TAIL_LIFT -> R.string.need_TAIL_LIFT
    StopNeed.PALLET_JACK -> R.string.need_PALLET_JACK
    StopNeed.CRANE -> R.string.need_CRANE
    StopNeed.FORKLIFT -> R.string.need_FORKLIFT
    StopNeed.REFRIGERATED -> R.string.need_REFRIGERATED
}

/** „Merce“: what, how many pieces, how many metres of the loading floor. */
@Composable
internal fun GoodsCard(stop: StopView) {
    val goods = stop.goodsDescription
    val count = stop.packageCount
    val metres = stop.loadingDm?.takeIf { it > 0 }
    if (goods == null && count == null && metres == null) return
    val locale = LocalConfiguration.current.locales[0]
    DetailCard(Icons.Inventory2, stringResource(R.string.goods)) {
        goods?.let { Text(it, style = RottaType.Body.copy(color = Palette.Text)) }
        val facts = listOfNotNull(
            count?.let { pluralStringResource(R.plurals.parcels_count, it, it) },
            metres?.let { stringResource(R.string.loading_m, UiFormat.metres(it, locale)) },
        )
        if (facts.isNotEmpty()) Text(facts.joinToString(" · "), style = RottaType.BodyStrong)
    }
}

/** „Per conto di“: only the customer's name and the order's number (server inv. 86) — no price. */
@Composable
internal fun BehalfCard(stop: StopView) {
    val code = stop.commessaCode ?: return
    DetailCard(Icons.Business, stringResource(R.string.on_behalf_title)) {
        stop.commessaCustomer?.let { Text(it, style = RottaType.BodyStrong) }
        val order = listOfNotNull(stringResource(R.string.commessa_code, code), stop.commessaRef?.let { stringResource(R.string.commessa_ref, it) })
        Text(order.joinToString(" · "), style = RottaType.Caption)
    }
}

/** „Origine del carico“: where the goods of this delivery were loaded. */
@Composable
internal fun OriginCard(origin: List<StopView>) {
    if (origin.isEmpty()) return
    DetailCard(Icons.Warehouse, stringResource(R.string.origin_title)) {
        origin.forEach { p ->
            Text(p.name, style = RottaType.BodyStrong)
            Text(UiFormat.address(p), style = RottaType.Caption)
        }
    }
}

/** The way to "Segnala ritardo", and the announced arrival once there is one (android/SPEC inv. 37). */
@Composable
internal fun DelayCard(expectedArrival: Long?, open: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(Icons.Schedule, size = 24.dp, tint = if (expectedArrival != null) Palette.Danger else Palette.AmberSoft)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (expectedArrival != null) {
                    Text(stringResource(R.string.delay_reported, UiFormat.time(expectedArrival)), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.delay_change), style = RottaType.Caption)
                } else {
                    Text(stringResource(R.string.delay_title), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.delay_card_text), style = RottaType.Caption)
                }
            }
            Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
        }
    }
}

@Composable
internal fun ParcelsCard(parcels: List<ParcelEntity>) {
    if (parcels.isEmpty()) return
    val scanned = parcels.count { it.scannedAt != null }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.parcels), style = RottaType.Headline, modifier = Modifier.weight(1f).semantics { heading() })
                Text(pluralStringResource(R.plurals.parcels_progress, parcels.size, scanned, parcels.size), style = RottaType.Caption.copy(color = Palette.TextMid))
            }
            val progress = pluralStringResource(R.plurals.parcels_progress, parcels.size, scanned, parcels.size)
            Box(
                Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)).background(Palette.Well)
                    .border(1.dp, Palette.Hairline, RoundedCornerShape(5.dp)).semantics { contentDescription = progress },
            ) {
                Box(
                    Modifier.fillMaxWidth(scanned.toFloat() / parcels.size).height(10.dp).clip(RoundedCornerShape(5.dp))
                        .background(Brush.horizontalGradient(listOf(Palette.SkyTop, Palette.Sky))),
                )
            }
            parcels.take(MAX_PARCELS_SHOWN).forEach { p ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val done = p.scannedAt != null
                    Glyph(if (done) Icons.CheckCircle else Icons.RadioButtonUnchecked, size = 22.dp, tint = if (done) Palette.SkyTop else Palette.Mute)
                    Spacer(Modifier.width(10.dp))
                    Text(p.barcode, style = RottaType.Body.copy(color = Palette.Text), modifier = Modifier.weight(1f))
                    Text(stringResource(if (done) R.string.parcel_scanned else R.string.parcel_waiting), style = RottaType.Caption)
                }
            }
        }
    }
}

@Composable
internal fun InfoCard(icon: String, tint: Color, title: String, body: String, big: Boolean = false) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = if (big) Alignment.CenterVertically else Alignment.Top) {
            Glyph(icon, size = if (big) 28.dp else 22.dp, tint = tint)
            Spacer(Modifier.width(14.dp))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = RottaType.Caption)
                Text(body, style = if (big) RottaType.Figure else RottaType.Body.copy(color = Palette.Text))
            }
        }
    }
}

private const val MAX_PARCELS_SHOWN = 40
