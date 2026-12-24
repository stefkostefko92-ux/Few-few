package eu.carbonstealth.rotta.ui.hours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.AbsenceKind
import eu.carbonstealth.rotta.core.hoursMinutes
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * „Assenze“ in „Ore“ (android/SPEC inv. 49): the driver's own records of the month, leave asked for, sickness or
 * injury told, a request withdrawn. No note and no file anywhere — the kind, the days and a number are all there is.
 */
@Composable
internal fun AbsenceSection(a: AbsencesUi, actions: HoursActions) {
    val locale = LocalConfiguration.current.locales[0]
    var asking by rememberSaveable { mutableStateOf<String?>(null) }
    var cancelling by rememberSaveable { mutableStateOf<String?>(null) }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Today, size = 26.dp, tint = Palette.Ice)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.absences_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
            }
            if (a.rows.isEmpty()) Text(stringResource(R.string.absences_none), style = RottaType.Body)
            a.rows.forEach { AbsenceLine(it, locale) { id -> cancelling = id } }
            if (a.canAdd) {
                ResponsiveGroup(items = 2, minItemWidth = 160.dp) { item, _ ->
                    PrimaryButton(stringResource(R.string.absence_request), Icons.Today, { asking = REQUEST }, item, height = 56.dp)
                    GlassButton(stringResource(R.string.absence_notice), Icons.Sms, { asking = NOTICE }, item, height = 56.dp)
                }
            }
        }
    }
    when (asking) {
        REQUEST -> RequestDialog(a.today, locale, dismiss = { asking = null }) { kind, from, to, minutes ->
            asking = null
            actions.requestAbsence(kind, from, to, minutes)
        }
        NOTICE -> NoticeDialog(a.today, locale, a.logistica, dismiss = { asking = null }) { kind, from, to, protocol ->
            asking = null
            actions.noticeAbsence(kind, from, to, protocol)
        }
    }
    cancelling?.let { id ->
        CancelAbsenceDialog(dismiss = { cancelling = null }) {
            cancelling = null
            actions.cancelAbsence(id)
        }
    }
}

private const val REQUEST = "request"
private const val NOTICE = "notice"

/** One record is one stop for TalkBack; „Annulla richiesta“ stays a stop of its own. */
@Composable
private fun AbsenceLine(row: AbsenceRow, locale: Locale, cancel: (String) -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(stringResource(kindLabel(row.kind)), style = RottaType.BodyStrong)
            val length = row.minutes?.let { stringResource(R.string.absence_part, hoursMinutes(it)) } ?: stringResource(R.string.absence_full_day)
            Text("${period(row, locale)} · $length", style = RottaType.Caption)
            val (icon, tint, text) = stateOf(row.state)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(icon, size = 16.dp, tint = tint)
                Spacer(Modifier.width(6.dp))
                Text(stringResource(text), style = RottaType.Caption.copy(color = tint))
            }
            if (row.protocol) Text(stringResource(R.string.absence_protocol_sent), style = RottaType.Caption)
            if (row.cancelQueued) Text(stringResource(R.string.absence_cancel_queued), style = RottaType.Caption.copy(color = Palette.Ice))
        }
        val id = row.id
        if (row.cancellable && id != null) {
            GlassButton(stringResource(R.string.absence_cancel), Icons.Close, { cancel(id) }, Modifier.fillMaxWidth().padding(top = 4.dp), height = 48.dp)
        }
    }
}

/** A kind this version does not know (a newer server) is just „Assenza“, never guessed. */
internal fun kindLabel(kind: String): Int = when (AbsenceKind.of(kind)) {
    AbsenceKind.FERIE -> R.string.absence_kind_ferie
    AbsenceKind.PERMESSO -> R.string.absence_kind_permesso
    AbsenceKind.EX_FESTIVITA -> R.string.absence_kind_ex_festivita
    AbsenceKind.MALATTIA -> R.string.absence_kind_malattia
    AbsenceKind.INFORTUNIO -> R.string.absence_kind_infortunio
    AbsenceKind.CONGEDO -> R.string.absence_kind_congedo
    AbsenceKind.ALTRO -> R.string.absence_kind_altro
    null -> R.string.absence_kind_other
}

private fun stateOf(state: AbsenceState): Triple<String, Color, Int> = when (state) {
    AbsenceState.QUEUED -> Triple(Icons.CloudSync, Palette.Ice, R.string.absence_state_queued)
    AbsenceState.REQUESTED -> Triple(Icons.Schedule, Palette.AmberSoft, R.string.absence_state_requested)
    AbsenceState.APPROVED -> Triple(Icons.CheckCircle, Palette.Ok, R.string.absence_state_approved)
    AbsenceState.COMMUNICATED -> Triple(Icons.TaskAlt, Palette.Ok, R.string.absence_state_communicated)
    AbsenceState.REJECTED -> Triple(Icons.Block, Palette.Danger, R.string.absence_state_rejected)
    AbsenceState.CANCELLED -> Triple(Icons.Close, Palette.TextMid, R.string.absence_state_cancelled)
    AbsenceState.OTHER -> Triple(Icons.Info, Palette.TextMid, R.string.absence_state_other)
}

/** „Mer 9 dic“ or „Mer 9 dic – Ven 11 dic“; a date this version cannot read is shown as it came. */
private fun period(row: AbsenceRow, locale: Locale): String {
    val from = row.from?.let { dayLabel(it, locale) } ?: row.rawFrom
    val to = row.to?.let { dayLabel(it, locale) } ?: row.rawTo
    return if (row.rawFrom == row.rawTo) from else "$from – $to"
}

/** „Mer 9 dic“: the short day of „Ore“, for absences and corrections alike. */
internal fun dayLabel(day: LocalDate, locale: Locale): String =
    DateTimeFormatter.ofPattern("EEE d MMM", locale).format(day).replaceFirstChar { it.titlecase(locale) }
