package eu.carbonstealth.rotta.ui.hours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.core.AbsenceRules
import eu.carbonstealth.rotta.core.AbsenceSpan
import eu.carbonstealth.rotta.ui.components.ChoiceChip
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.util.Locale

/** The dialogs of „Assenze“ (android/SPEC inv. 49): the days by steppers, no calendar to get lost in. */

private val SpanSaver = listSaver<AbsenceSpan, Long>(
    save = { listOf(it.from.toEpochDay(), it.to.toEpochDay()) },
    restore = { AbsenceSpan(LocalDate.ofEpochDay(it[0]), LocalDate.ofEpochDay(it[1])) },
)

/** „Chiedi ferie o permesso“: the kind, the days and, for one day only, the hours. The office decides. */
@Composable
internal fun RequestDialog(today: LocalDate, locale: Locale, dismiss: () -> Unit, send: (AbsenceKind, LocalDate, LocalDate, Int?) -> Unit) {
    var kind by rememberSaveable { mutableStateOf(AbsenceKind.FERIE) }
    var span by rememberSaveable(stateSaver = SpanSaver) { mutableStateOf(AbsenceSpan.of(today)) }
    val hours = rememberTextFieldState()
    val typed = span.oneDay && hours.text.isNotBlank()
    val minutes = if (typed) AbsenceRules.partMinutes(hours.text.toString()) else null
    val hoursBad = typed && minutes == null
    GlassDialog(stringResource(R.string.absence_request), dismiss, dismissOnScrim = false) {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.absence_request_lead), style = RottaType.Body)
            KindChoice(AbsenceKind.REQUEST, kind) { kind = it }
            Days(span, today, locale) { span = it }
            if (span.oneDay) {
                LabeledField(stringResource(R.string.absence_hours), stringResource(R.string.absence_hours_hint), hours, 5, KeyboardType.Decimal)
                if (hoursBad) Text(stringResource(R.string.absence_hours_bad), style = RottaType.Caption.copy(color = Palette.AmberSoft))
            }
            PrimaryButton(
                stringResource(R.string.absence_send_request), Icons.Send, { send(kind, span.from, span.to, minutes) }, Modifier.fillMaxWidth(),
                enabled = !hoursBad, height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
        }
    }
}

/**
 * „Comunica malattia o infortunio sul lavoro“: the kind, the days and, if the driver has it, the certificate number —
 * only the number, said in so many words. The reminder follows the chosen kind and the company's contract
 * ([AbsenceRules.noticeReminder]) and blocks nothing.
 */
@Composable
internal fun NoticeDialog(
    today: LocalDate, locale: Locale, logistica: Boolean, dismiss: () -> Unit, send: (AbsenceKind, LocalDate, LocalDate, String?) -> Unit,
) {
    var kind by rememberSaveable { mutableStateOf(AbsenceKind.MALATTIA) }
    var span by rememberSaveable(stateSaver = SpanSaver) { mutableStateOf(AbsenceSpan.of(today)) }
    val protocol = rememberTextFieldState()
    val number = protocol.text.trim().toString()
    val protocolBad = number.isNotEmpty() && AbsenceRules.problem(kind, span.from, span.to, null, number) != null
    GlassDialog(stringResource(R.string.absence_notice), dismiss, dismissOnScrim = false) {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                stringResource(reminderText(AbsenceRules.noticeReminder(kind, logistica))),
                style = RottaType.Body,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            KindChoice(AbsenceKind.NOTICE, kind) { kind = it }
            Days(span, today, locale) { span = it }
            LabeledField(stringResource(R.string.absence_protocol), stringResource(R.string.absence_protocol_example), protocol, 30, KeyboardType.Ascii)
            Text(stringResource(R.string.absence_protocol_hint), style = RottaType.Caption)
            if (protocolBad) Text(stringResource(R.string.absence_protocol_bad), style = RottaType.Caption.copy(color = Palette.AmberSoft))
            PrimaryButton(
                stringResource(R.string.absence_send_notice), Icons.Send, { send(kind, span.from, span.to, number.ifEmpty { null }) },
                Modifier.fillMaxWidth(), enabled = !protocolBad, height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
        }
    }
}

private fun reminderText(reminder: AbsenceRules.NoticeReminder): Int = when (reminder) {
    AbsenceRules.NoticeReminder.SICKNESS_LOGISTICA -> R.string.absence_notice_reminder
    AbsenceRules.NoticeReminder.INJURY -> R.string.absence_notice_reminder_injury
    AbsenceRules.NoticeReminder.GENERIC -> R.string.absence_notice_reminder_custom
}

@Composable
internal fun CancelAbsenceDialog(dismiss: () -> Unit, confirm: () -> Unit) {
    GlassDialog(stringResource(R.string.absence_cancel_title), dismiss) {
        Text(stringResource(R.string.absence_cancel_text), style = RottaType.Body)
        PrimaryButton(stringResource(R.string.absence_cancel), Icons.Close, confirm, Modifier.fillMaxWidth(), height = 56.dp)
        GlassButton(stringResource(R.string.absence_keep), null, dismiss, Modifier.fillMaxWidth())
    }
}

@Composable
private fun KindChoice(kinds: List<AbsenceKind>, chosen: AbsenceKind, pick: (AbsenceKind) -> Unit) {
    Text(stringResource(R.string.absence_kind), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
    FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        kinds.forEach { k -> ChoiceChip(stringResource(kindLabel(k.name)), null, selected = k == chosen, onClick = { pick(k) }) }
    }
}

@Composable
private fun Days(span: AbsenceSpan, today: LocalDate, locale: Locale, change: (AbsenceSpan) -> Unit) {
    DayStepper(stringResource(R.string.absence_from), span.from, locale, { change(span.moveFrom(-1, today)) }, { change(span.moveFrom(1, today)) })
    DayStepper(stringResource(R.string.absence_to), span.to, locale, { change(span.moveTo(-1, today)) }, { change(span.moveTo(1, today)) })
}

/** A day a step at a time; the new day is read out by TalkBack. */
@Composable
private fun DayStepper(label: String, day: LocalDate, locale: Locale, back: () -> Unit, forward: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = RottaType.Label.copy(color = Palette.TextMid))
        Row(verticalAlignment = Alignment.CenterVertically) {
            CircleGlassButton(Icons.ArrowBack, stringResource(R.string.absence_day_prev, label), back)
            val text = "${dayLabel(day, locale)} ${day.year}"
            Text(
                text,
                style = RottaType.BodyStrong,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f).padding(horizontal = 8.dp).semantics {
                    contentDescription = "$label $text"
                    liveRegion = LiveRegionMode.Polite
                },
            )
            CircleGlassButton(Icons.ChevronRight, stringResource(R.string.absence_day_next, label), forward)
        }
    }
}
