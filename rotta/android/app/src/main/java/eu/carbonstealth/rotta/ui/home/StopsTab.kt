package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** Every stop of the trip in order, with its state in words and icon (not colour alone). */
@Composable
fun StopsContent(stops: List<StopView>, openStop: (String) -> Unit, modifier: Modifier = Modifier) {
    val res = LocalResources.current
    LazyColumn(modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Text(stringResource(R.string.tab_stops), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp, bottom = 4.dp).semantics { heading() })
        }
        if (stops.isEmpty()) {
            item { EmptySlab(stringResource(R.string.today_no_trip_title), stringResource(R.string.today_no_trip_text), Icons.PinDrop) }
        }
        itemsIndexed(stops, key = { _, s -> s.id }) { index, stop ->
            val (icon, tint, label) = stateOf(stop)
            GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button) { openStop(stop.id) }, corner = 26.dp) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${index + 1}", style = RottaType.Figure.copy(color = Palette.TextDim), modifier = Modifier.width(32.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(stop.name, style = RottaType.BodyStrong)
                        Text(UiFormat.address(stop), style = RottaType.Caption)
                        Text(UiFormat.window(res, stop), style = RottaType.Caption.copy(color = Palette.AmberSoft))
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
        item { Spacer(Modifier.padding(bottom = 88.dp)) }
    }
}

private fun stateOf(stop: StopView): Triple<String, androidx.compose.ui.graphics.Color, Int> = when {
    stop.pendingClose != null -> Triple(Icons.CloudSync, Palette.Ice, R.string.status_sending)
    stop.status == "DONE" -> Triple(Icons.CheckCircle, Palette.Ok, R.string.status_done)
    stop.status == "FAILED" -> Triple(Icons.Report, Palette.Danger, R.string.status_failed)
    else -> Triple(Icons.RadioButtonUnchecked, Palette.TextDim, R.string.status_pending)
}
