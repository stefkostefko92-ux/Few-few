package eu.carbonstealth.rotta.ui.home

import eu.carbonstealth.rotta.ui.components.RouteLine
import eu.carbonstealth.rotta.route.RouteEstimate
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.AmberChip
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.util.Locale

/** The hero of the day: where to go next, by when, what to bring back. */
@Composable
fun NextStopSlab(stop: StopView, position: Int, total: Int, locale: Locale, actions: TodayActions, route: RouteEstimate? = null) {
    val res = LocalResources.current
    GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
        Column(Modifier.padding(start = 22.dp, end = 22.dp, top = 22.dp, bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                KindChip(stop.kind)
                Spacer(Modifier.weight(1f))
                Text(stringResource(R.string.stop_of, position, total), style = RottaType.Caption)
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stop.name, style = RottaType.Display, modifier = Modifier.semantics { heading() })
                Text(UiFormat.address(stop), style = RottaType.Body)
            }
            route?.let { RouteLine(it) }
            val parcels = stop.parcelsTotal.takeIf { it > 0 } ?: stop.packageCount
            val second = stop.expectedCents != null || parcels != null
            ResponsiveGroup(items = if (second) 2 else 1, minItemWidth = 140.dp, spacing = 10.dp) { item, _ ->
                val late = stop.expectedArrival
                if (late != null) {
                    // The arrival the driver announced: the customer's time stays in the caption (inv. 37).
                    Figure("~" + UiFormat.time(late), stringResource(R.string.delay_figure_caption, UiFormat.window(res, stop)), item)
                } else {
                    Figure(UiFormat.window(res, stop), stringResource(R.string.window_caption), item)
                }
                when {
                    stop.expectedCents != null -> Figure(UiFormat.euro(stop.expectedCents, locale), stringResource(R.string.cod_to_collect), item)
                    parcels != null -> Figure(pluralStringResource(R.plurals.parcels_count, parcels, parcels), stringResource(R.string.parcels), item)
                }
            }
            val facts = buildList {
                val parcels = stop.parcelsTotal.takeIf { it > 0 } ?: stop.packageCount
                if (parcels != null && stop.expectedCents != null) add(pluralStringResource(R.plurals.parcels_count, parcels, parcels))
                stop.goodsDescription?.let(::add)
            }
            if (facts.isNotEmpty()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Glyph(Icons.Description, size = 20.dp, tint = Palette.Ice)
                    Spacer(Modifier.width(8.dp))
                    Text(facts.joinToString(", "), style = RottaType.Body.copy(color = Palette.Text))
                }
            }
            ResponsiveGroup(items = 2, minItemWidth = 140.dp, spacing = 10.dp) { item, _ ->
                NavigateButton(stop, actions.navigate, item)
                PrimaryButton(stringResource(R.string.open_stop), null, { actions.openStop(stop.id) }, item, height = 56.dp)
            }
        }
    }
}

@Composable
fun KindChip(kind: String) {
    val pickup = kind == "PICKUP"
    AmberChip(stringResource(if (pickup) R.string.kind_pickup else R.string.kind_delivery), if (pickup) Icons.Outbox else Icons.MoveToInbox)
}

@Composable
private fun Figure(value: String, caption: String, modifier: Modifier = Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(20.dp)).background(Palette.WellSoft)
            .border(1.dp, Palette.Hairline, RoundedCornerShape(20.dp)).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(value, style = RottaType.Figure)
        Text(caption, style = RottaType.Caption)
    }
}
