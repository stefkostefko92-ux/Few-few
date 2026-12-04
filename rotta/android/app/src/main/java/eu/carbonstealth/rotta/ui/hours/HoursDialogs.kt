package eu.carbonstealth.rotta.ui.hours

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.HoursRepository
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.net.HoursWeekDto
import eu.carbonstealth.rotta.net.OtherWeekDto
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The dialogs of the month (android/SPEC inv. 48): the dispute note and the confirmation with other employers' hours. */

@Composable
internal fun DisputeDialog(dismiss: () -> Unit, send: (String) -> Unit) {
    val note = rememberTextFieldState()
    val hint = stringResource(R.string.dispute_hint)
    val shape = RoundedCornerShape(18.dp)
    GlassDialog(stringResource(R.string.dispute_title), dismiss, dismissOnScrim = false) {
        Text(stringResource(R.string.dispute_lead), style = RottaType.Body)
        Box(Modifier.fillMaxWidth().heightIn(min = 96.dp).clip(shape).background(Palette.Well).border(1.dp, Palette.Hairline, shape).padding(14.dp)) {
            if (note.text.isEmpty()) Text(hint, style = RottaType.Body.copy(color = Palette.TextDim))
            BasicTextField(
                state = note,
                inputTransformation = InputTransformation.maxLengthTrim(HoursRepository.NOTE_MAX),
                textStyle = RottaType.Body.copy(color = Palette.Text),
                cursorBrush = SolidColor(Palette.Focus),
                lineLimits = TextFieldLineLimits.MultiLine(minHeightInLines = 3, maxHeightInLines = 6),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = hint },
            )
        }
        PrimaryButton(
            stringResource(R.string.dispute_send), Icons.Send, { send(note.text.toString()) }, Modifier.fillMaxWidth(),
            enabled = note.text.isNotBlank(), height = 56.dp,
        )
        GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
    }
}

/** „Confermo“: first the question of art. 4 c. 4 D.Lgs. 234/2007; „Sì“ asks the hours of each week. */
@Composable
internal fun ConfirmDialog(
    weeks: List<HoursWeekDto>,
    locale: Locale,
    dismiss: () -> Unit,
    confirm: (Boolean, List<OtherWeekDto>) -> Unit,
    startOnWeeks: Boolean = false,
) {
    var asking by rememberSaveable { mutableStateOf(startOnWeeks) }
    if (!asking) {
        GlassDialog(stringResource(R.string.other_title), dismiss, dismissOnScrim = false) {
            Text(stringResource(R.string.other_lead), style = RottaType.Body)
            ResponsiveGroup(items = 2, minItemWidth = 120.dp) { item, _ ->
                GlassButton(stringResource(R.string.other_no), null, { confirm(false, emptyList()) }, item, height = 56.dp)
                PrimaryButton(stringResource(R.string.other_yes), null, { asking = true }, item, height = 56.dp)
            }
            GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
        }
        return
    }
    val fields = weeks.map { rememberTextFieldState() }
    val entered = weeks.mapIndexedNotNull { i, w ->
        val text = fields[i].text.toString()
        if (text.isBlank()) null else OtherWeekDto(w.monday, HoursUiBuilder.parseWeekHours(text) ?: return@mapIndexedNotNull null)
    }
    // A week with text that is not a number stops the confirmation instead of being dropped without a word.
    val invalid = weeks.indices.any { fields[it].text.isNotBlank() && HoursUiBuilder.parseWeekHours(fields[it].text.toString()) == null }
    GlassDialog(stringResource(R.string.weeks_title), dismiss, dismissOnScrim = false) {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.weeks_lead), style = RottaType.Body)
            weeks.forEachIndexed { i, w ->
                val day = runCatching { LocalDate.parse(w.monday) }.getOrNull()
                val label = stringResource(R.string.weeks_label, day?.let { DateTimeFormatter.ofPattern("d MMM", locale).format(it) } ?: w.monday)
                WeekField(label, fields[i])
            }
            if (entered.isEmpty() || invalid) Text(stringResource(R.string.weeks_needed), style = RottaType.Caption.copy(color = Palette.AmberSoft))
            PrimaryButton(
                stringResource(R.string.weeks_confirm), Icons.Check, { confirm(true, entered) }, Modifier.fillMaxWidth(),
                enabled = entered.isNotEmpty() && !invalid, height = 56.dp,
            )
            GlassButton(stringResource(R.string.cancel), null, dismiss, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun WeekField(label: String, state: TextFieldState) = LabeledField(label, stringResource(R.string.weeks_hint), state, 6, KeyboardType.Decimal)

/** One line of text in a dialog of „Ore“: the label above, the hint inside until something is typed. */
@Composable
internal fun LabeledField(label: String, hint: String, state: TextFieldState, maxLength: Int, keyboard: KeyboardType) {
    val shape = RoundedCornerShape(18.dp)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = RottaType.Label.copy(color = Palette.TextMid))
        Box(Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(shape).background(Palette.Well).border(1.dp, Palette.Hairline, shape).padding(horizontal = 14.dp, vertical = 14.dp)) {
            if (state.text.isEmpty()) Text(hint, style = RottaType.Body.copy(color = Palette.TextDim))
            BasicTextField(
                state = state,
                inputTransformation = InputTransformation.maxLengthTrim(maxLength),
                textStyle = RottaType.Body.copy(color = Palette.Text),
                cursorBrush = SolidColor(Palette.Focus),
                lineLimits = TextFieldLineLimits.SingleLine,
                keyboardOptions = KeyboardOptions(keyboardType = keyboard, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "$label, $hint" },
            )
        }
    }
}
