package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.glass
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * „Fermate“ (android/SPEC inv. 46): the first screen is the day — the trip, the run, the next stop over the map —
 * and below it, one scroll away, every stop of the trip in order.
 */
@Composable
fun StopsHomeContent(ui: TodayUi, actions: TodayActions, modifier: Modifier = Modifier) {
    val locale = LocalConfiguration.current.locales[0]
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    var listTop by remember { mutableIntStateOf(0) }
    BoxWithConstraints(modifier) {
        val screen = maxHeight
        Column(Modifier.verticalScroll(scroll).fillMaxWidth().padding(horizontal = 12.dp)) {
            Column(Modifier.heightIn(min = screen).fillMaxWidth(), verticalArrangement = Arrangement.SpaceBetween) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    ui.brand?.let { BrandStrip(it) }
                    Header(ui, locale, actions.openOptions, actions.openChat)
                    if (ui.clockWrong) Notice(stringResource(R.string.clock_wrong), Icons.Schedule)
                    TrackingCapsule(ui, actions)
                    if (ui.checklistDue > 0) ChecklistOffer(ui.checklistDue, actions.openChecklist)
                    ui.odometerDue?.let { OdometerOffer(it, actions.openOdometer) }
                    ui.update?.let { eu.carbonstealth.rotta.ui.update.UpdateOffer(it, ui.updating, ui.updateOutcome, actions.installUpdate) }
                    if (ui.askNotifications) AlertsOffer(actions.enableNotifications, actions.notificationsLater)
                }
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 24.dp, bottom = 12.dp)) {
                    val open = ui.stops.filter { it.effectiveStatus == "PENDING" }
                    val next = open.firstOrNull()
                    when {
                        ui.trip == null -> EmptySlab(stringResource(R.string.today_no_trip_title), stringResource(R.string.today_no_trip_text), Icons.Today)
                        next == null -> AllDoneSlab(ui, actions)
                        else -> {
                            NextStopSlab(next, ui.stops.indexOf(next) + 1, ui.stops.size, locale, actions, ui.route)
                            if (open.size > 1) ThenPill(open.drop(1)) { scope.launch { scroll.animateScrollTo(listTop) } }
                        }
                    }
                }
            }
            if (ui.stops.isNotEmpty()) {
                StopList(ui.stops, actions.openStop, Modifier.onGloballyPositioned { listTop = it.positionInParent().y.roundToInt() })
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

/** Every stop of the trip in order, with its state in words and icon (not colour alone). */
@Composable
private fun StopList(stops: List<StopView>, openStop: (String) -> Unit, modifier: Modifier = Modifier) {
    val res = LocalResources.current
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.tab_stops), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp, bottom = 4.dp).semantics { heading() })
        stops.forEachIndexed { index, stop ->
            val (icon, tint, label) = stateOf(stop)
            GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button) { openStop(stop.id) }, corner = 26.dp) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${index + 1}", style = RottaType.Figure.copy(color = Palette.TextDim), modifier = Modifier.width(32.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(stop.name, style = RottaType.BodyStrong)
                        Text(UiFormat.address(stop), style = RottaType.Caption)
                        Text(UiFormat.window(res, stop), style = RottaType.Caption.copy(color = Palette.AmberSoft))
                        stop.commessaCode?.let { Text(stringResource(R.string.commessa_code, it), style = RottaType.Caption) }
                        if (stop.conflict) Text(stringResource(R.string.conflict_note), style = RottaType.Caption.copy(color = Palette.Danger))
                    }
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

private fun stateOf(stop: StopView): Triple<String, Color, Int> = when {
    stop.pendingClose != null -> Triple(Icons.CloudSync, Palette.Ice, R.string.status_sending)
    stop.status == "DONE" -> Triple(Icons.CheckCircle, Palette.Ok, R.string.status_done)
    stop.status == "FAILED" -> Triple(Icons.Report, Palette.Danger, R.string.status_failed)
    else -> Triple(Icons.RadioButtonUnchecked, Palette.TextDim, R.string.status_pending)
}

/** The stops after the next one; a tap scrolls down to the list. */
@Composable
private fun ThenPill(rest: List<StopView>, onClick: () -> Unit) {
    val cities = rest.mapNotNull { it.city }.distinct().take(2).joinToString(", ").ifEmpty { rest.first().name }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).glass(RoundedCornerShape(26.dp), LocalBackdrop.current, shadow = 12.dp)
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 18.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(Icons.Route, size = 20.dp, tint = Palette.TextDim)
        Spacer(Modifier.width(10.dp))
        Text(pluralStringResource(R.plurals.then_more, rest.size, rest.size, cities), style = RottaType.Body.copy(color = Palette.Text), modifier = Modifier.weight(1f))
        Glyph(Icons.ExpandMore, size = 22.dp, tint = Palette.TextDim)
    }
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

@Composable
internal fun NavigateButton(stop: StopView, navigate: (StopView) -> Unit, modifier: Modifier = Modifier) =
    GlassButton(stringResource(R.string.navigate), Icons.Navigation, { navigate(stop) }, modifier)
