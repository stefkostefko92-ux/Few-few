package eu.carbonstealth.rotta.ui.deliveries

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.net.DeliveriesResponse
import eu.carbonstealth.rotta.net.DeliveryRowDto
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Days and times are Italian time, like the server's month (server inv. 78). */
val ROME: ZoneId = ZoneId.of("Europe/Rome")

/**
 * "Le mie consegne" (android/SPEC inv. 43). [data] null = loading, or offline with nothing loaded yet.
 * [savedAt] is set when the network is gone and the month shown is the copy loaded earlier in this run.
 */
@Immutable
data class DeliveriesUi(
    val month: YearMonth,
    val current: YearMonth,
    val data: DeliveriesResponse?,
    val offline: Boolean,
    val savedAt: Long? = null,
)

@Composable
fun DeliveriesContent(ui: DeliveriesUi, back: () -> Unit, pick: (YearMonth) -> Unit) {
    val locale = LocalConfiguration.current.locales[0]
    Column(Modifier.fillMaxSize().padding(horizontal = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp, end = 4.dp, bottom = 8.dp)) {
            CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), back)
            Spacer(Modifier.width(12.dp))
            Column {
                Text(stringResource(R.string.deliveries_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.deliveries_sub), style = RottaType.Caption)
            }
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { MonthBar(ui, locale, pick) }
            if (ui.offline) {
                item {
                    val text = ui.savedAt?.let { stringResource(R.string.deliveries_saved, time(it, locale)) }
                        ?: stringResource(R.string.deliveries_offline)
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 8.dp)) {
                        Glyph(Icons.CloudOff, size = 18.dp, tint = Palette.TextMid)
                        Spacer(Modifier.width(8.dp))
                        Text(text, style = RottaType.Caption)
                    }
                }
            }
            val d = ui.data
            when {
                d == null && !ui.offline -> item { Text(stringResource(R.string.deliveries_loading), style = RottaType.Body, modifier = Modifier.padding(8.dp)) }
                d != null -> {
                    item { Totals(d, locale) }
                    if (d.truncated) item { Text(stringResource(R.string.deliveries_truncated), style = RottaType.Caption, modifier = Modifier.padding(horizontal = 8.dp)) }
                    if (d.items.isEmpty()) {
                        item { Text(stringResource(R.string.deliveries_empty), style = RottaType.Body, modifier = Modifier.padding(8.dp)) }
                    }
                    byDay(d.items).forEach { (day, rows) ->
                        item(key = "day-$day") { DayHeader(day, locale) }
                        items(rows, key = { it.stopId }) { DeliveryRow(it, locale) }
                    }
                    if (d.failed.isNotEmpty()) {
                        item(key = "failed") {
                            Text(
                                pluralStringResource(R.plurals.deliveries_failed, d.failedCount, d.failedCount),
                                style = RottaType.BodyStrong,
                                modifier = Modifier.padding(start = 8.dp, top = 10.dp).semantics { heading() },
                            )
                        }
                        items(d.failed, key = { "f-${it.stopId}" }) { FailedRow(it, locale) }
                    }
                }
            }
            item { Spacer(Modifier.padding(bottom = 24.dp)) }
        }
    }
}

@Composable
private fun MonthBar(ui: DeliveriesUi, locale: Locale, pick: (YearMonth) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp)) {
        CircleGlassButton(Icons.ChevronRight, stringResource(R.string.deliveries_prev), { pick(ui.month.minusMonths(1)) }, Modifier.rotate(180f))
        Text(
            ui.month.format(DateTimeFormatter.ofPattern("LLLL yyyy", locale)).replaceFirstChar { it.titlecase(locale) },
            style = RottaType.Title,
            modifier = Modifier.weight(1f).padding(horizontal = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        // No future months: the next button is there only for a past month.
        if (ui.month < ui.current) {
            CircleGlassButton(Icons.ChevronRight, stringResource(R.string.deliveries_next), { pick(ui.month.plusMonths(1)) })
        } else {
            Spacer(Modifier.size(48.dp))
        }
    }
}

@Composable
private fun Totals(d: DeliveriesResponse, locale: Locale) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("${d.total}", style = RottaType.Display, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                Spacer(Modifier.width(12.dp))
                Text(
                    stringResource(R.string.deliveries_total),
                    style = RottaType.Body.copy(color = Palette.TextMid),
                    modifier = Modifier.padding(bottom = 8.dp),
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Schedule, size = 20.dp, tint = if (d.pending > 0) Palette.AmberSoft else Palette.Ok)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.deliveries_pending, d.pending), style = RottaType.BodyStrong)
            }
            Text(
                d.lastCheckAt?.let { stringResource(R.string.deliveries_last_check, dateTime(it, locale)) }
                    ?: stringResource(R.string.deliveries_never_checked),
                style = RottaType.Caption,
            )
        }
    }
}

@Composable
private fun DayHeader(day: LocalDate, locale: Locale) {
    Text(
        day.format(DateTimeFormatter.ofPattern("EEEE d MMMM", locale)).replaceFirstChar { it.titlecase(locale) },
        style = RottaType.Label.copy(color = Palette.TextMid),
        modifier = Modifier.padding(start = 8.dp, top = 6.dp).semantics { heading() },
    )
}

@Composable
private fun DeliveryRow(r: DeliveryRowDto, locale: Locale) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 22.dp) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(time(Instant.parse(r.completedAt).toEpochMilli(), locale), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.widthIn(min = 52.dp))
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text(listOfNotNull(r.name, r.city).joinToString(" · "), style = RottaType.BodyStrong)
                r.reference?.let { Text(stringResource(R.string.deliveries_trip, it), style = RottaType.Caption) }
            }
            Spacer(Modifier.width(8.dp))
            if (r.checked) {
                Glyph(Icons.Verified, size = 20.dp, tint = Palette.Ok)
                Spacer(Modifier.width(4.dp))
                Text(stringResource(R.string.deliveries_checked), style = RottaType.Caption)
            } else {
                Text(stringResource(R.string.deliveries_unchecked), style = RottaType.Caption.copy(color = Palette.AmberSoft))
            }
        }
    }
}

@Composable
private fun FailedRow(r: DeliveryRowDto, locale: Locale) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 22.dp) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(Icons.Block, size = 20.dp, tint = Palette.Danger)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(r.name, style = RottaType.BodyStrong)
                Text(dateTime(r.completedAt, locale), style = RottaType.Caption)
            }
            Text(outcome(r.outcomeCode), style = RottaType.Label.copy(color = Palette.Danger))
        }
    }
}

@Composable
private fun outcome(code: String?): String = when (code) {
    "REFUSED" -> stringResource(R.string.outcome_refused)
    "ABSENT" -> stringResource(R.string.outcome_absent)
    "PARTIAL" -> stringResource(R.string.outcome_partial)
    else -> stringResource(R.string.problem)
}

/** The server sends the rows newest first; the days keep that order. */
private fun byDay(rows: List<DeliveryRowDto>): List<Pair<LocalDate, List<DeliveryRowDto>>> =
    rows.groupBy { Instant.parse(it.completedAt).atZone(ROME).toLocalDate() }.toList()

private fun time(epochMs: Long, locale: Locale): String =
    DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).format(Instant.ofEpochMilli(epochMs).atZone(ROME))

private fun dateTime(iso: String, locale: Locale): String =
    DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale).format(Instant.parse(iso).atZone(ROME))
