package eu.carbonstealth.rotta.ui.stop

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.DelayReason
import eu.carbonstealth.rotta.ui.components.ChoiceChip
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** What the driver chose so far; the screen keeps it, the dialog only draws it (android/SPEC inv. 37). */
data class DelayChoice(val reason: DelayReason? = null, val minutes: Int? = null)

/** "Segnala ritardo": why, how much later, an optional line for the office. Two taps are enough. */
@Composable
fun DelayDialog(
    choice: DelayChoice,
    note: TextFieldState,
    pick: (DelayChoice) -> Unit,
    send: () -> Unit,
    dismiss: () -> Unit,
) {
    GlassDialog(stringResource(R.string.delay_title), dismiss, dismissOnScrim = false) {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.delay_lead), style = RottaType.Body)
            Text(stringResource(R.string.delay_why), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
            FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                DelayReason.entries.forEach { r ->
                    ChoiceChip(stringResource(r.label), null, selected = choice.reason == r, onClick = { pick(choice.copy(reason = r)) })
                }
            }
            Text(stringResource(R.string.delay_how_much), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
            FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                DelayReason.QUICK_MINUTES.forEach { m ->
                    ChoiceChip(stringResource(R.string.delay_minutes, m), null, selected = choice.minutes == m, onClick = { pick(choice.copy(minutes = m)) })
                }
            }
            NoteField(note)
            PrimaryButton(
                stringResource(R.string.delay_send),
                Icons.Send,
                send,
                Modifier.fillMaxWidth(),
                enabled = choice.reason != null && choice.minutes != null,
                height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun NoteField(note: TextFieldState) {
    val label = stringResource(R.string.delay_note_hint)
    val shape = RoundedCornerShape(18.dp)
    Box(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(shape).background(Palette.Well)
            .border(1.dp, Palette.Hairline, shape).padding(horizontal = 14.dp, vertical = 14.dp),
    ) {
        if (note.text.isEmpty()) Text(label, style = RottaType.Body.copy(color = Palette.TextDim))
        BasicTextField(
            state = note,
            inputTransformation = InputTransformation.maxLengthTrim(DelayReason.NOTE_MAX),
            textStyle = RottaType.Body.copy(color = Palette.Text),
            cursorBrush = SolidColor(Palette.Focus),
            lineLimits = TextFieldLineLimits.MultiLine(maxHeightInLines = 3),
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
        )
    }
}
