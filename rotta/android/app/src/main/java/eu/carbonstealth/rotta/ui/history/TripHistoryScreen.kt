package eu.carbonstealth.rotta.ui.history

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.net.HistoryTripDto
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.text.NumberFormat
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** "I miei viaggi" (android/SPEC inv. 40): null trips = still loading; [offline] = no answer from the server. */
@Immutable
data class TripHistoryUi(val trips: List<HistoryTripDto>?, val offline: Boolean)

@Composable
fun TripHistoryContent(ui: TripHistoryUi, back: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(horizontal = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp, end = 4.dp, bottom = 8.dp)) {
            CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), back)
            Spacer(Modifier.width(12.dp))
            Column {
                Text(stringResource(R.string.trips_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.trips_sub), style = RottaType.Caption)
            }
        }
        when {
            ui.offline -> Text(stringResource(R.string.trips_offline), style = RottaType.Body, modifier = Modifier.padding(8.dp))
            ui.trips == null -> Text(stringResource(R.string.trips_loading), style = RottaType.Body, modifier = Modifier.padding(8.dp))
            ui.trips.isEmpty() -> Text(stringResource(R.string.trips_empty), style = RottaType.Body, modifier = Modifier.padding(8.dp))
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(ui.trips, key = { it.id }) { TripRow(it) }
                item { Spacer(Modifier.padding(bottom = 24.dp)) }
            }
        }
    }
}

@Composable
private fun TripRow(t: HistoryTripDto) {
    val locale = LocalConfiguration.current.locales[0]
    val day = LocalDate.parse(t.date).format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale))
    GlassPanel(Modifier.fillMaxWidth(), corner = 24.dp) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(day, style = RottaType.BodyStrong, modifier = Modifier.weight(1f))
                t.plate?.let { Text(it, style = RottaType.Label.copy(color = Palette.TextMid)) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.TaskAlt, size = 18.dp, tint = Palette.Ice)
                Spacer(Modifier.width(6.dp))
                Text(pluralStringResource(R.plurals.trips_stops, t.stops.total, t.stops.done, t.stops.total), style = RottaType.Body)
                if (t.stops.failed > 0) {
                    Spacer(Modifier.width(10.dp))
                    Text(pluralStringResource(R.plurals.trips_failed, t.stops.failed, t.stops.failed), style = RottaType.Body.copy(color = Palette.Danger))
                }
            }
            val driven = t.drivenKm
            val route = t.routeKm
            if (driven != null || route != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Glyph(Icons.Route, size = 18.dp, tint = Palette.AmberSoft)
                    Spacer(Modifier.width(6.dp))
                    Text(
                        when {
                            driven != null -> pluralStringResource(R.plurals.trips_driven, driven, driven)
                            else -> stringResource(R.string.trips_route, String.format(locale, "%.1f", route))
                        },
                        style = RottaType.Body.copy(color = Palette.Text),
                    )
                }
            }
            if (t.odometerStartKm != null || t.odometerEndKm != null) {
                Text(
                    stringResource(
                        R.string.trips_odometer,
                        t.odometerStartKm?.let(NumberFormat.getIntegerInstance(locale)::format) ?: "—",
                        t.odometerEndKm?.let(NumberFormat.getIntegerInstance(locale)::format) ?: "—",
                    ),
                    style = RottaType.Caption,
                )
            }
        }
    }
}
