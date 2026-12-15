package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.RouteLine
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/**
 * „Fermate“ (android/SPEC inv. 46): the day on top — the trip, the run, the cards — and right under it every stop of
 * the trip in order, each with the picture of its kind. The km and time to the next stop sit in its row (inv. 39).
 */
@Composable
fun StopsHomeContent(ui: TodayUi, actions: TodayActions, modifier: Modifier = Modifier) {
    val locale = LocalConfiguration.current.locales[0]
    Column(
        modifier.verticalScroll(rememberScrollState()).fillMaxWidth().padding(horizontal = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        ui.brand?.let { BrandStrip(it) }
        Header(ui, locale, actions.openOptions, actions.openChat)
        if (ui.clockWrong) Notice(stringResource(R.string.clock_wrong), Icons.Schedule)
        TrackingCapsule(ui, actions)
        if (ui.checklistDue > 0) ChecklistOffer(ui.checklistDue, actions.openChecklist)
        ui.odometerDue?.let { OdometerOffer(it, actions.openOdometer) }
        if (ui.shiftReminder) ShiftReminder(actions.openHours)
        ui.update?.let { eu.carbonstealth.rotta.ui.update.UpdateOffer(it, ui.updating, ui.updateOutcome, actions.installUpdate) }
        if (ui.askNotifications) AlertsOffer(actions.enableNotifications, actions.notificationsLater)
        val next = ui.stops.firstOrNull { it.effectiveStatus == "PENDING" }
        when {
            ui.trip == null -> EmptySlab(stringResource(R.string.today_no_trip_title), stringResource(R.string.today_no_trip_text), Icons.Today)
            next == null -> AllDoneSlab(ui, actions)
        }
        if (ui.stops.isNotEmpty()) StopList(ui.stops, next?.id, ui.route, actions.openStop)
        Spacer(Modifier.height(12.dp))
    }
}

/** Every stop of the trip in order: the picture of its kind, the place, the time and its state in words and icon. */
@Composable
private fun StopList(stops: List<StopView>, nextId: String?, route: RouteEstimate?, openStop: (String) -> Unit) {
    val res = LocalResources.current
    // With large text the words would break in narrow columns: the kind goes on top and the state under the place,
    // so the text has the whole width of the row (inv. 26).
    val largeText = LocalDensity.current.fontScale > LARGE_TEXT
    Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.tab_stops), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 4.dp, bottom = 4.dp).semantics { heading() })
        stops.forEachIndexed { index, stop ->
            val (icon, tint, label) = stateOf(stop)
            GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button) { openStop(stop.id) }, corner = 26.dp) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${index + 1}", style = RottaType.Figure.copy(color = Palette.TextDim), modifier = Modifier.width(28.dp))
                    if (!largeText) {
                        KindTile(stop.kind, Modifier.width(76.dp))
                        Spacer(Modifier.width(10.dp))
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        if (largeText) KindLine(stop.kind, Modifier.padding(bottom = 4.dp))
                        Text(stop.name, style = RottaType.BodyStrong)
                        Text(UiFormat.address(stop), style = RottaType.Caption)
                        Text(UiFormat.window(res, stop), style = RottaType.Caption.copy(color = Palette.AmberSoft))
                        stop.commessaCode?.let { Text(stringResource(R.string.commessa_code, it), style = RottaType.Caption) }
                        if (stop.conflict) Text(stringResource(R.string.conflict_note), style = RottaType.Caption.copy(color = Palette.Danger))
                        if (stop.id == nextId) route?.let { RouteLine(it, Modifier.padding(top = 4.dp)) }
                        if (largeText) {
                            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Glyph(icon, size = 20.dp, tint = tint)
                                Text(stringResource(label), style = RottaType.Caption.copy(color = tint))
                            }
                        }
                    }
                    if (!largeText) {
                        Spacer(Modifier.width(8.dp))
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Glyph(icon, size = 24.dp, tint = tint)
                            Text(stringResource(label), style = RottaType.Caption.copy(color = tint))
                        }
                    }
                }
            }
        }
    }
}

/** Above this font scale the kind leaves its tile and takes a line of its own. */
private const val LARGE_TEXT = 1.3f

private fun stateOf(stop: StopView): Triple<String, Color, Int> = when {
    stop.pendingClose != null -> Triple(Icons.CloudSync, Palette.Ice, R.string.status_sending)
    stop.status == "DONE" -> Triple(Icons.CheckCircle, Palette.Ok, R.string.status_done)
    stop.status == "FAILED" -> Triple(Icons.Report, Palette.Danger, R.string.status_failed)
    else -> Triple(Icons.RadioButtonUnchecked, Palette.TextDim, R.string.status_pending)
}

@Composable
private fun AllDoneSlab(ui: TodayUi, actions: TodayActions) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Glyph(Icons.TaskAlt, size = 36.dp, tint = Palette.Ok)
            Text(stringResource(R.string.all_done_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
            Text(stringResource(R.string.all_done_text), style = RottaType.Body)
            val s = ui.session
            if (s != null) PrimaryButton(stringResource(R.string.action_end_trip), Icons.Flag, { actions.endTrip(s.localId) }, Modifier.fillMaxWidth())
        }
    }
}

@Composable
internal fun EmptySlab(title: String, text: String, icon: String) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Glyph(icon, size = 34.dp, tint = Palette.Ice)
            Text(title, style = RottaType.Title, modifier = Modifier.semantics { heading() })
            Text(text, style = RottaType.Body)
        }
    }
}
