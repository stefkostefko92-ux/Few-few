package eu.carbonstealth.rotta.ui.stop

import eu.carbonstealth.rotta.ui.components.RouteLine
import eu.carbonstealth.rotta.route.RouteEstimate
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.ParcelEntity
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.components.bottomScrim
import eu.carbonstealth.rotta.ui.components.TileButton
import eu.carbonstealth.rotta.ui.home.KindChip
import eu.carbonstealth.rotta.ui.home.Notice
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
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
)

@Composable
fun StopContent(stop: StopView, position: Int, total: Int, parcels: List<ParcelEntity>, actions: StopActions, route: RouteEstimate? = null) {
    val ctx = LocalContext.current
    val locale = LocalConfiguration.current.locales[0]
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
                        Text(UiFormat.window(LocalResources.current, stop), style = RottaType.Label.copy(color = Palette.AmberSoft))
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(stop.name, style = RottaType.Title.copy(fontSize = RottaType.Display.fontSize), modifier = Modifier.semantics { heading() })
                        Text(UiFormat.address(stop), style = RottaType.Body)
                    }
                    if (stop.effectiveStatus == "PENDING") route?.let { RouteLine(it) }
                    val phone = stop.customerPhone
                    ResponsiveGroup(items = if (phone != null) 3 else 2, minItemWidth = 104.dp) { item, stacked ->
                        TileButton(stringResource(R.string.navigate), Icons.Navigation, { actions.navigate(stop) }, item, horizontal = stacked)
                        if (phone != null) TileButton(stringResource(R.string.call), Icons.Call, { actions.call(phone) }, item, horizontal = stacked)
                        TileButton(stringResource(R.string.scan_parcels), Icons.BarcodeScanner, actions.scanParcels, item, horizontal = stacked)
                    }
                }
            }
            if (stop.effectiveStatus == "PENDING") DelayCard(stop.expectedArrival, actions.delay)
            ParcelsCard(stop, parcels)
            if (stop.expectedCents != null) {
                InfoCard(Icons.Payments, Palette.AmberSoft, stringResource(R.string.cod_label), UiFormat.euro(stop.expectedCents, locale), big = true)
            }
            stop.goodsDescription?.let { InfoCard(Icons.Inventory2, Palette.Ice, stringResource(R.string.goods), it) }
            stop.notes?.let { InfoCard(Icons.Sms, Palette.Ice, stringResource(R.string.office_note), it) }
            Spacer(Modifier.height(160.dp))
        }
        if (stop.effectiveStatus == "PENDING") {
            val label = if (stop.kind == "PICKUP") R.string.complete_pickup else R.string.complete_delivery
            BoxWithConstraints(Modifier.align(Alignment.BottomCenter).fillMaxWidth().bottomScrim().padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp)) {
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
    }
}

/** The way to "Segnala ritardo", and the announced arrival once there is one (android/SPEC inv. 37). */
@Composable
private fun DelayCard(expectedArrival: Long?, open: () -> Unit) {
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
private fun ParcelsCard(stop: StopView, parcels: List<ParcelEntity>) {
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
private fun InfoCard(icon: String, tint: Color, title: String, body: String, big: Boolean = false) {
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
