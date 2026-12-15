package eu.carbonstealth.rotta.ui.hours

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.HoursRejection
import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.home.EmptySlab
import eu.carbonstealth.rotta.ui.home.NavCard
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/**
 * „Ore“ (android/SPEC inv. 48): the information before the first punch, then the shift card and the month for the
 * payroll. No state of its own beyond open dialogs — the data and the actions come in. No sound anywhere: every
 * punch is a visible line (EAA, inv. 26).
 */
@Composable
fun HoursContent(
    ui: HoursUi,
    actions: HoursActions,
    modifier: Modifier = Modifier,
    /** Opened from „Opzioni“ → „Informativa“: show the information first. */
    openInfo: Boolean = false,
    infoShown: () -> Unit = {},
) {
    var viewInfo by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(openInfo) {
        if (openInfo) {
            viewInfo = true
            infoShown()
        }
    }
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.tab_hours), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp).semantics { heading() })
        ui.rejected?.let { RejectedNotice(it, actions.dismissRejected) }
        val info = ui.info
        when {
            !ui.loaded -> EmptySlab(stringResource(R.string.hours_loading_title), stringResource(R.string.hours_loading_text), Icons.Schedule)
            info != null && !ui.infoRead -> InfoCard(info, read = false, actions.openNotice) { actions.acknowledge() }
            info != null && viewInfo -> InfoCard(info, read = true, actions.openNotice) { viewInfo = false }
            else -> {
                if (info != null) NavCard(Icons.Info, Palette.Ice, stringResource(R.string.hours_info_link), stringResource(R.string.hours_info_link_text)) { viewInfo = true }
                if (ui.showShift) ShiftCard(ui, actions)
                ui.absences?.let { AbsenceSection(it, actions) }
                MonthSection(ui, actions)
            }
        }
        Spacer(Modifier.padding(bottom = 88.dp))
    }
}

@Composable
private fun RejectedNotice(kind: HoursRejection, dismiss: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, corner = 24.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Glyph(Icons.Warning, size = 24.dp, tint = Palette.Danger)
                Spacer(Modifier.width(12.dp))
                val text = when (kind) {
                    HoursRejection.PUNCH -> R.string.punch_rejected
                    HoursRejection.MONTH -> R.string.month_rejected
                    HoursRejection.ABSENCE -> R.string.absence_rejected
                }
                Text(stringResource(text), style = RottaType.BodyStrong, modifier = Modifier.weight(1f))
            }
            GlassButton(stringResource(R.string.hours_notice_close), null, dismiss, Modifier.fillMaxWidth(), height = 48.dp)
        }
    }
}

@Composable
private fun ShiftCard(ui: HoursUi, actions: HoursActions) {
    var confirmEnd by rememberSaveable { mutableStateOf(false) }
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp, sheen = true) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Schedule, size = 26.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.shift_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
            }
            if (ui.today.isEmpty()) {
                Text(stringResource(R.string.shift_none), style = RottaType.Body)
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { ui.today.forEach { PunchLine(it) } }
            }
            if (ui.shiftButtons.isNotEmpty()) {
                ResponsiveGroup(items = ui.shiftButtons.size, minItemWidth = 140.dp) { item, _ ->
                    ui.shiftButtons.forEach { kind ->
                        val label = stringResource(buttonLabel(kind))
                        val tap = { if (kind == ShiftKind.END) confirmEnd = true else actions.punch(kind) }
                        when (kind) {
                            ShiftKind.START, ShiftKind.BREAK_END -> PrimaryButton(label, Icons.PlayArrow, tap, item, height = 60.dp)
                            ShiftKind.BREAK_START -> GlassButton(label, Icons.Pause, tap, item, height = 60.dp)
                            ShiftKind.END -> GlassButton(label, Icons.Flag, tap, item, height = 60.dp)
                        }
                    }
                }
            }
        }
    }
    if (confirmEnd) {
        GlassDialog(stringResource(R.string.shift_end_title), { confirmEnd = false }) {
            PrimaryButton(
                stringResource(R.string.shift_end), Icons.Flag,
                { confirmEnd = false; actions.punch(ShiftKind.END) },
                Modifier.fillMaxWidth(), height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, { confirmEnd = false }, Modifier.fillMaxWidth())
        }
    }
}

private fun buttonLabel(kind: ShiftKind): Int = when (kind) {
    ShiftKind.START -> R.string.shift_start
    ShiftKind.BREAK_START -> R.string.shift_break
    ShiftKind.BREAK_END -> R.string.shift_resume
    ShiftKind.END -> R.string.shift_end
}

/** A kind this version does not know (a newer server) is named „unknown“, never guessed. */
internal fun lineLabel(kind: String): Int = when (ShiftKind.of(kind)) {
    ShiftKind.START -> R.string.punch_start
    ShiftKind.BREAK_START -> R.string.punch_break_start
    ShiftKind.BREAK_END -> R.string.punch_break_end
    ShiftKind.END -> R.string.punch_end
    null -> R.string.punch_unknown
}

@Composable
private fun PunchLine(punch: PunchRow) {
    // The time never breaks („10:0 / 0“ with large text): it takes the width it needs, the label and the queue mark
    // share the rest, one under the other.
    Row(verticalAlignment = Alignment.Top) {
        Text(
            punch.atMs?.let { UiFormat.time(it) } ?: "–",
            style = RottaType.BodyStrong,
            softWrap = false,
            maxLines = 1,
            modifier = Modifier.widthIn(min = 56.dp).padding(end = 10.dp),
        )
        Column(Modifier.weight(1f)) {
            Text(stringResource(lineLabel(punch.kind)), style = RottaType.Body.copy(color = Palette.Text))
            if (punch.pending) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Glyph(Icons.CloudSync, size = 18.dp, tint = Palette.Ice)
                    Spacer(Modifier.width(4.dp))
                    Text(stringResource(R.string.shift_pending), style = RottaType.Caption.copy(color = Palette.Ice))
                }
            }
        }
    }
}
