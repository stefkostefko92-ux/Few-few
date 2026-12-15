package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.CommessaLine
import eu.carbonstealth.rotta.ui.TripCard
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.time.ZoneId

@Immutable
data class CommesseUi(val cards: List<TripCard>, val today: LocalDate)

/**
 * „Commesse“ (android/SPEC inv. 46): the trips of today and the next days with their orders, and under them the
 * „Cronologia“ — the driver's trips and deliveries.
 */
@Composable
fun CommesseContent(ui: CommesseUi, openTrips: () -> Unit, openDeliveries: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.tab_commesse), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp).semantics { heading() })
        SectionTitle(stringResource(R.string.upcoming_title))
        if (ui.cards.isEmpty()) {
            EmptySlab(stringResource(R.string.upcoming_empty_title), stringResource(R.string.upcoming_empty_text), Icons.Inventory2)
        }
        ui.cards.forEach { TripOrders(it, ui.today) }
        SectionTitle(stringResource(R.string.chronology_title))
        NavCard(Icons.Route, Palette.AmberSoft, stringResource(R.string.trips_title), stringResource(R.string.trips_sub), openTrips)
        NavCard(Icons.DoneAll, Palette.Ice, stringResource(R.string.deliveries_title), stringResource(R.string.deliveries_sub), openDeliveries)
        Spacer(Modifier.padding(bottom = 88.dp))
    }
}

@Composable
private fun TripOrders(card: TripCard, today: LocalDate) {
    val locale = LocalConfiguration.current.locales[0]
    // The date comes from the server: one that does not parse is shown as it came, never a crash.
    val day = runCatching { LocalDate.parse(card.trip.date) }.getOrNull()
    val dayLabel = when (day) {
        null -> card.trip.date
        today -> stringResource(R.string.day_today)
        today.plusDays(1) -> stringResource(R.string.day_tomorrow)
        else -> UiFormat.dayTitle(day.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli(), locale)
    }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            // Day on its own line and plate with progress under it: with large text nothing is squeezed (inv. 26).
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(dayLabel, style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                val plate = (card.trip.vehiclePlate ?: card.trip.reference)?.replace(' ', '\u00A0')
                val progress = pluralStringResource(R.plurals.stops_progress, card.total, card.done, card.total)
                Text(listOfNotNull(plate, progress).joinToString(" · "), style = RottaType.Caption.copy(color = Palette.TextMid))
            }
            card.lines.forEach { OrderLine(it) }
            if (card.looseStops > 0) {
                Text(pluralStringResource(R.plurals.loose_stops, card.looseStops, card.looseStops), style = RottaType.Caption)
            }
        }
    }
}

@Composable
private fun OrderLine(line: CommessaLine) {
    Row(verticalAlignment = Alignment.Top) {
        Glyph(Icons.Inventory2, size = 22.dp, tint = Palette.Ice, modifier = Modifier.padding(top = 1.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            val title = listOfNotNull(stringResource(R.string.commessa_code, line.code), line.reference?.let { stringResource(R.string.commessa_ref, it) })
            Text(title.joinToString(" · "), style = RottaType.BodyStrong)
            val route = listOfNotNull(line.from, line.to).distinct().joinToString(" → ")
            if (route.isNotEmpty()) Text(route, style = RottaType.Body.copy(color = Palette.Text))
            line.goods?.let { Text(it, style = RottaType.Caption) }
            line.customer?.let { Text(stringResource(R.string.on_behalf, it), style = RottaType.Caption) }
            Text(pluralStringResource(R.plurals.stops_progress, line.total, line.done, line.total), style = RottaType.Caption.copy(color = Palette.TextMid))
        }
    }
}

@Composable
internal fun SectionTitle(text: String) {
    Text(text, style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.padding(start = 8.dp, top = 8.dp).semantics { heading() })
}

/** A card that opens another screen: icon, title, one line, chevron. */
@Composable
internal fun NavCard(icon: String, tint: Color, title: String, sub: String, onClick: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(icon, size = 26.dp, tint = tint)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = RottaType.BodyStrong)
                Text(sub, style = RottaType.Caption)
            }
            Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
        }
    }
}
