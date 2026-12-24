package eu.carbonstealth.rotta.ui.checklist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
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
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.DelayReason
import eu.carbonstealth.rotta.net.ChecklistItemDto
import eu.carbonstealth.rotta.ui.components.ChoiceChip
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.components.bottomScrim
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** The pre-trip check as the screen draws it (android/SPEC inv. 38). [answers]: itemId → yes/no, absent = not yet. */
@Immutable
data class ChecklistUi(
    val items: List<ChecklistItemDto>,
    val answers: Map<String, Boolean>,
    val notes: Map<String, TextFieldState>,
    val required: Boolean,
    val tripLabel: String?,
)

class ChecklistActions(
    val back: () -> Unit,
    val answer: (itemId: String, ok: Boolean) -> Unit,
    val confirm: () -> Unit,
    val skip: () -> Unit,
)

@Composable
fun ChecklistContent(ui: ChecklistUi, actions: ChecklistActions) {
    val open = ui.items.count { it.id !in ui.answers }
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp, end = 4.dp)) {
                CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), actions.back)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.checklist_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                    ui.tripLabel?.let { Text(stringResource(R.string.today_trip, it), style = RottaType.Caption) }
                }
            }
            Text(
                stringResource(if (ui.required) R.string.checklist_lead_required else R.string.checklist_lead),
                style = RottaType.Body,
                modifier = Modifier.padding(horizontal = 8.dp),
            )
            ui.items.forEachIndexed { n, item -> Question(n + 1, item, ui.answers[item.id], ui.notes[item.id], actions) }
            Spacer(Modifier.heightIn(min = 180.dp))
        }
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().bottomScrim().padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (open > 0) {
                Text(
                    pluralStringResource(R.plurals.checklist_open, open, open),
                    style = RottaType.Caption.copy(color = Palette.TextMid),
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
            }
            PrimaryButton(stringResource(R.string.checklist_confirm), Icons.TaskAlt, actions.confirm, Modifier.fillMaxWidth(), enabled = open == 0)
            if (!ui.required) GlassButton(stringResource(R.string.checklist_skip), null, actions.skip, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun Question(number: Int, item: ChecklistItemDto, answer: Boolean?, note: TextFieldState?, actions: ChecklistActions) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text("$number.", style = RottaType.BodyStrong.copy(color = Palette.TextDim), modifier = Modifier.width(28.dp))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.text, style = RottaType.BodyStrong)
                    if (item.critical) Text(stringResource(R.string.checklist_critical), style = RottaType.Caption.copy(color = Palette.AmberSoft))
                }
            }
            ResponsiveGroup(items = 2, minItemWidth = 120.dp, modifier = Modifier.selectableGroup()) { mod, _ ->
                ChoiceChip(stringResource(R.string.checklist_yes), Icons.Check, selected = answer == true, onClick = { actions.answer(item.id, true) }, modifier = mod)
                ChoiceChip(stringResource(R.string.checklist_no), Icons.Report, selected = answer == false, onClick = { actions.answer(item.id, false) }, modifier = mod)
            }
            if (answer == false && note != null) NoteField(note)
        }
    }
}

@Composable
private fun NoteField(note: TextFieldState) {
    val label = stringResource(R.string.checklist_note_hint)
    val shape = RoundedCornerShape(18.dp)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(shape).background(Palette.Well)
            .border(1.dp, Palette.Hairline, shape).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(Icons.Sms, size = 18.dp, tint = Palette.TextDim)
        Spacer(Modifier.width(10.dp))
        Box(Modifier.weight(1f)) {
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
}
