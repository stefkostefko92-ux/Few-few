package eu.carbonstealth.rotta.ui.stop

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.ParcelEntity
import eu.carbonstealth.rotta.data.RETURN_KIND
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.AmberChip
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.components.RouteLine
import eu.carbonstealth.rotta.ui.components.TileButton
import eu.carbonstealth.rotta.ui.components.bottomScrim
import eu.carbonstealth.rotta.ui.home.KindChip
import eu.carbonstealth.rotta.ui.home.Notice
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

class StopActions(
    val back: () -> Unit,
    val navigate: (StopView) -> Unit,
    val call: (String) -> Unit,
    val scanParcels: () -> Unit,
    val problem: () -> Unit,
    val complete: () -> Unit,
    val delay: () -> Unit = {},
    /** „Sono arrivato in sede“: closes the return to base with one tap (inv. 47, server inv. 89). */
    val arriveAtBase: () -> Unit = {},
)

/** What the detail shows besides the stop itself (android/SPEC inv. 47). */
@Immutable
data class StopDetailUi(
    /** The company turned „Letta“ on: the driver sees that this version counts as read. */
    val readReceipts: Boolean = false,
    /** Where the load of this delivery comes from (Orders.originOf). */
    val origin: List<StopView> = emptyList(),
)

/**
 * „Dettaglio“ of a stop (android/SPEC inv. 47): the city and the km on top, then the place, the times, what the
 * place needs, the goods, on whose behalf, the office note and where the load comes from; the big button at the
 * bottom closes the stop. The return to base has only the place, „Naviga“ and „Sono arrivato in sede“ (asked once).
 */
@Composable
fun StopContent(
    stop: StopView,
    position: Int,
    total: Int,
    parcels: List<ParcelEntity>,
    actions: StopActions,
    route: RouteEstimate? = null,
    detail: StopDetailUi = StopDetailUi(),
) {
    val locale = LocalConfiguration.current.locales[0]
    val pending = stop.effectiveStatus == "PENDING"
    val home = stop.kind == RETURN_KIND
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp, end = 4.dp)) {
                CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), actions.back)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.stop_of, position, total), style = RottaType.Headline, modifier = Modifier.weight(1f))
            }
            if (stop.conflict) Notice(stringResource(R.string.conflict_note), Icons.Info)
            GlassPanel(Modifier.fillMaxWidth(), corner = 32.dp, sheen = true) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        KindChip(stop.kind)
                        if (detail.readReceipts && pending && stop.readCurrent) AmberChip(stringResource(R.string.read_badge), Icons.DoneAll)
                    }
                    Text(
                        stop.city?.takeIf { it.isNotBlank() } ?: stop.name,
                        style = RottaType.Title.copy(fontSize = RottaType.Display.fontSize),
                        modifier = Modifier.semantics { heading() },
                    )
                    if (pending) route?.let { RouteLine(it) }
                    val phone = stop.customerPhone.takeUnless { home }
                    ResponsiveGroup(items = if (home) 1 else if (phone != null) 3 else 2, minItemWidth = 104.dp) { item, stacked ->
                        TileButton(stringResource(R.string.navigate), Icons.Navigation, { actions.navigate(stop) }, item, horizontal = stacked)
                        if (phone != null) TileButton(stringResource(R.string.call), Icons.Call, { actions.call(phone) }, item, horizontal = stacked)
                        if (!home) TileButton(stringResource(R.string.scan_parcels), Icons.BarcodeScanner, actions.scanParcels, item, horizontal = stacked)
                    }
                }
            }
            PlaceCard(stop)
            if (!home) {
                TimesCard(stop)
                if (pending) DelayCard(stop.expectedArrival, actions.delay)
                NeedsCard(stop.needList)
                GoodsCard(stop)
                BehalfCard(stop)
                if (stop.expectedCents != null) {
                    InfoCard(Icons.Payments, Palette.AmberSoft, stringResource(R.string.cod_label), UiFormat.euro(stop.expectedCents, locale), big = true)
                }
            }
            stop.notes?.let { InfoCard(Icons.Sms, Palette.Ice, stringResource(R.string.office_note), it) }
            if (!home) {
                ParcelsCard(parcels)
                OriginCard(detail.origin)
            }
            Spacer(Modifier.height(160.dp))
        }
        if (pending && home) ArriveBar(actions.arriveAtBase, Modifier.align(Alignment.BottomCenter))
        if (pending && !home) CloseBar(stop, actions, Modifier.align(Alignment.BottomCenter))
    }
}

/**
 * The return to base: one big button, no „Completa“ and no „Problema“ — there is nothing to hand over. It asks once
 * before closing: the return cannot be reopened from the phone and, as the last stop, it ends the trip.
 */
@Composable
private fun ArriveBar(arrive: () -> Unit, modifier: Modifier) {
    var asking by rememberSaveable { mutableStateOf(false) }
    Box(modifier.fillMaxWidth().bottomScrim().padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp)) {
        PrimaryButton(stringResource(R.string.arrived_at_base), Icons.Warehouse, { asking = true }, Modifier.fillMaxWidth())
    }
    if (asking) {
        GlassDialog(stringResource(R.string.arrive_confirm_title), { asking = false }) {
            Text(stringResource(R.string.arrive_confirm_text), style = RottaType.Body)
            PrimaryButton(
                stringResource(R.string.arrive_confirm_ok),
                Icons.Warehouse,
                {
                    asking = false
                    arrive()
                },
                Modifier.fillMaxWidth(),
                height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, { asking = false }, Modifier.fillMaxWidth())
        }
    }
}

/** The big button that closes the stop, and „Problema“ beside or under it. */
@Composable
private fun CloseBar(stop: StopView, actions: StopActions, modifier: Modifier) {
    val label = if (stop.kind == "PICKUP") R.string.complete_pickup else R.string.complete_delivery
    BoxWithConstraints(modifier.fillMaxWidth().bottomScrim().padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp)) {
        val wide = maxWidth >= 420.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)
        if (wide) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                GlassButton(stringResource(R.string.problem), Icons.Report, actions.problem, Modifier.weight(1f), iconTint = Palette.AmberSoft, height = 64.dp)
                PrimaryButton(stringResource(label), Icons.TaskAlt, actions.complete, Modifier.weight(2f))
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryButton(stringResource(label), Icons.TaskAlt, actions.complete, Modifier.fillMaxWidth())
                GlassButton(stringResource(R.string.problem), Icons.Report, actions.problem, Modifier.fillMaxWidth(), iconTint = Palette.AmberSoft)
            }
        }
    }
}
