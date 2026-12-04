package eu.carbonstealth.rotta.ui.hours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.core.hoursMinutes
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.net.CorrectionDto
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The month in „Ore“ (android/SPEC inv. 48): status, totals, days, the office's corrections, confirm or dispute. */

@Composable
internal fun MonthSection(ui: HoursUi, actions: HoursActions) {
    val m = ui.month
    val locale = LocalConfiguration.current.locales[0]
    var confirmAsk by rememberSaveable { mutableStateOf(false) }
    var disputeAsk by rememberSaveable { mutableStateOf(false) }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                CircleGlassButton(Icons.ArrowBack, stringResource(R.string.month_prev), actions.previousMonth)
                Text(
                    DateTimeFormatter.ofPattern("LLLL yyyy", locale).format(m.month.atDay(1)).replaceFirstChar { it.titlecase(locale) },
                    style = RottaType.Headline,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f).padding(horizontal = 8.dp).semantics { heading() },
                )
                if (m.canNext) CircleGlassButton(Icons.ChevronRight, stringResource(R.string.month_next), actions.nextMonth) else Spacer(Modifier.size(48.dp))
            }
            StatusLine(m, locale)
            m.totals?.let { Totals(it) }
            if (m.status == "CLOSED") {
                if (m.answerPending) {
                    Text(stringResource(R.string.hours_answer_pending), style = RottaType.Caption.copy(color = Palette.Ice))
                } else {
                    ResponsiveGroup(items = 2, minItemWidth = 150.dp) { item, _ ->
                        GlassButton(stringResource(R.string.hours_dispute), Icons.Report, { disputeAsk = true }, item, height = 52.dp)
                        PrimaryButton(stringResource(R.string.hours_confirm), Icons.Check, { confirmAsk = true }, item, height = 52.dp)
                    }
                }
            }
            if (m.canDownload) {
                GlassButton(
                    stringResource(if (ui.downloading) R.string.hours_pdf_busy else R.string.hours_pdf),
                    Icons.Description,
                    actions.download,
                    Modifier.fillMaxWidth(),
                    height = 52.dp,
                )
            }
        }
    }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.hours_days_title), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
            if (m.days.isEmpty()) Text(stringResource(R.string.hours_days_empty), style = RottaType.Body)
            m.days.forEach { DayLine(it, locale) }
        }
    }
    if (m.corrections.isNotEmpty()) Corrections(m.corrections, locale)
    if (confirmAsk) {
        ConfirmDialog(m.weeks, locale, dismiss = { confirmAsk = false }, confirm = { other, weeks -> confirmAsk = false; actions.confirm(other, weeks) })
    }
    if (disputeAsk) DisputeDialog(dismiss = { disputeAsk = false }, send = { disputeAsk = false; actions.dispute(it) })
}

@Composable
private fun StatusLine(m: MonthUi, locale: Locale) {
    val (icon, tint, text) = when (m.status) {
        "OPEN" -> Triple(Icons.Schedule, Palette.TextMid, stringResource(R.string.month_open))
        "CLOSED" -> Triple(Icons.Warning, Palette.AmberSoft, stringResource(R.string.month_closed))
        "CONFIRMED" -> Triple(
            Icons.CheckCircle, Palette.Ok,
            stringResource(R.string.month_confirmed, m.confirmedAtMs?.let { UiFormat.date(it, locale) }.orEmpty()).trim(),
        )
        "DISPUTED" -> Triple(Icons.Report, Palette.Danger, stringResource(R.string.month_disputed))
        else -> Triple(Icons.Info, Palette.TextMid, stringResource(R.string.month_unknown))
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Glyph(icon, size = 22.dp, tint = tint)
        Spacer(Modifier.width(8.dp))
        Text(text, style = RottaType.BodyStrong.copy(color = tint))
    }
}

@Composable
private fun Totals(t: eu.carbonstealth.rotta.net.HoursTotalsDto) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(stringResource(R.string.hours_total), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.weight(1f))
            Duration(t.workMin, RottaType.Figure)
        }
        listOf(
            R.string.totals_ordinary to t.ordinaryMin,
            R.string.totals_overtime to t.overtimeMin,
            R.string.totals_night to t.nightMin,
            R.string.totals_holiday to t.holidayMin,
            R.string.totals_sunday to t.sundayMin,
        ).plus(listOfNotNull((R.string.totals_absence to t.absenceMin).takeIf { t.absenceMin > 0 })).forEach { (label, min) ->
            Row {
                Text(stringResource(label), style = RottaType.Caption, modifier = Modifier.weight(1f))
                Duration(min, RottaType.Caption.copy(color = Palette.Text))
            }
        }
    }
}

/** h:mm, read by TalkBack as hours and minutes. */
@Composable
private fun Duration(min: Int, style: androidx.compose.ui.text.TextStyle) {
    val m = min.coerceIn(0, 100_000)
    val spoken = stringResource(R.string.hours_value_a11y, m / 60, m % 60)
    Text(hoursMinutes(min), style = style, modifier = Modifier.semantics { contentDescription = spoken })
}

@Composable
private fun DayLine(day: DayRow, locale: Locale) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                // The date comes from the server: one that does not parse is shown as it came.
                val label = day.date?.let { DateTimeFormatter.ofPattern("EEE d", locale).format(it).replaceFirstChar { c -> c.titlecase(locale) } } ?: day.rawDate
                Text(label, style = RottaType.BodyStrong)
                val extra = listOfNotNull(
                    day.source?.let { stringResource(sourceLabel(it)) },
                    if (day.holiday) stringResource(R.string.hours_holiday) else null,
                )
                if (extra.isNotEmpty()) Text(extra.joinToString(" · "), style = RottaType.Caption)
            }
            Duration(day.workMin, RottaType.BodyStrong)
        }
        // The minutes of an approved absence, never its kind (android/SPEC inv. 49).
        if (day.absenceMin > 0) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Today, size = 16.dp, tint = Palette.Ice)
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.day_absence, hoursMinutes(day.absenceMin)), style = RottaType.Caption.copy(color = Palette.Ice))
            }
        }
        day.warnings.forEach { code ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Warning, size = 16.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(6.dp))
                Text(stringResource(warningLabel(code)), style = RottaType.Caption.copy(color = Palette.AmberSoft))
            }
        }
    }
}

private fun sourceLabel(source: String): Int = when (source) {
    "TACHO" -> R.string.source_tacho
    "APP" -> R.string.source_app
    "OFFICE" -> R.string.source_office
    "MIXED" -> R.string.source_mixed
    else -> R.string.source_other
}

private fun warningLabel(code: String): Int = when (code) {
    "NO_BREAK_6H" -> R.string.warn_no_break_6h
    "ABSENCE_WITH_WORK" -> R.string.warn_absence_with_work
    else -> R.string.warn_other
}

/** What the office changed in the month — every change a new record with its reason — so a dispute can be informed. */
@Composable
private fun Corrections(list: List<CorrectionDto>, locale: Locale) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.corr_title), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
            list.forEach { c ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    val type = stringResource(
                        when (c.type) {
                            "PUNCH_ADDED" -> R.string.corr_punch_added
                            "PUNCH_VOIDED" -> R.string.corr_punch_voided
                            "ADJUSTMENT" -> R.string.corr_adjustment
                            "ADJUSTMENT_VOIDED" -> R.string.corr_adjustment_voided
                            else -> R.string.corr_other
                        },
                    )
                    val what = listOfNotNull(
                        c.punchKind?.let { stringResource(lineLabel(it)) },
                        c.category?.let { stringResource(if (it == "WORK") R.string.corr_work else R.string.corr_available) },
                        c.minutes?.let { (if (it < 0) "−" else "+") + hoursMinutes(kotlin.math.abs(it)) },
                    )
                    Text((listOf(type) + what).joinToString(" · "), style = RottaType.BodyStrong)
                    val day = runCatching { LocalDate.parse(c.date) }.getOrNull()?.let { DateTimeFormatter.ofPattern("EEE d MMM", locale).format(it) } ?: c.date
                    val at = Times.parse(c.at)?.let { UiFormat.time(it) }
                    Text(listOfNotNull(day, at).joinToString(", "), style = RottaType.Caption)
                    if (c.reason.isNotBlank()) Text(stringResource(R.string.corr_reason, c.reason), style = RottaType.Caption.copy(color = Palette.Text))
                }
            }
        }
    }
}
