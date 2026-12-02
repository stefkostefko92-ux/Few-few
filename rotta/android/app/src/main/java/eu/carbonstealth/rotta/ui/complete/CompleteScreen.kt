package eu.carbonstealth.rotta.ui.complete

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.Outcome
import eu.carbonstealth.rotta.data.ProofEntity
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.components.bottomScrim
import eu.carbonstealth.rotta.ui.components.TileButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

class CompleteActions(
    val back: () -> Unit,
    val pick: (Outcome) -> Unit,
    val takePhoto: () -> Unit,
    val scanDocument: () -> Unit,
    val clearSignature: () -> Unit,
    val confirm: () -> Unit,
)

@Composable
fun CompleteContent(
    stop: StopView,
    form: CompleteForm,
    proofs: List<ProofEntity>,
    signature: SignatureState,
    cod: TextFieldState,
    note: TextFieldState,
    actions: CompleteActions,
) {
    val locale = LocalConfiguration.current.locales[0]
    val pickup = stop.kind == "PICKUP"
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp)) {
                CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), actions.back)
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(stringResource(if (pickup) R.string.complete_pickup else R.string.complete_delivery), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                    Text(listOfNotNull(stop.name, stop.city).joinToString(", "), style = RottaType.Caption)
                }
            }
            Section(stringResource(R.string.how_did_it_go)) {
                Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Outcome.entries.chunked(2).forEach { row ->
                        ResponsiveGroup(items = 2, minItemWidth = 150.dp) { item, _ ->
                            row.forEach { o -> OutcomeOption(o, pickup, o == form.outcome, { actions.pick(o) }, item) }
                        }
                    }
                }
            }
            Section(stringResource(R.string.proofs)) {
                ResponsiveGroup(items = 2, minItemWidth = 140.dp) { item, stacked ->
                    TileButton(stringResource(R.string.take_photo), Icons.PhotoCamera, actions.takePhoto, item, horizontal = stacked)
                    TileButton(stringResource(R.string.scan_document), Icons.DocumentScanner, actions.scanDocument, item, horizontal = stacked)
                }
                val photos = proofs.count { it.kind == "PHOTO" }
                val scans = proofs.count { it.kind == "SCAN" }
                if (photos + scans > 0) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Glyph(Icons.CheckCircle, size = 20.dp, tint = Palette.SkyTop)
                        Spacer(Modifier.width(8.dp))
                        val parts = buildList {
                            if (photos > 0) add(pluralStringResource(R.plurals.photo_count, photos, photos))
                            if (scans > 0) add(pluralStringResource(R.plurals.scan_count, scans, scans))
                        }
                        Text(parts.joinToString(", "), style = RottaType.Body.copy(color = Palette.Text))
                    }
                }
                if (form.imageError) Text(stringResource(R.string.proof_failed), style = RottaType.Caption.copy(color = Palette.Danger))
            }
            if (form.outcome.closesAsDone) {
                Section(stringResource(R.string.signature), trailing = { Clear(actions.clearSignature) }) {
                    SignaturePad(signature, stringResource(R.string.signature_hint))
                }
            }
            if (stop.expectedCents != null && form.outcome.closesAsDone) CodField(stop.expectedCents, form, cod, locale)
            Section(stringResource(R.string.note_label)) {
                Field(note, stringResource(R.string.note_label), KeyboardType.Text, maxLength = 1_000, modifier = Modifier.fillMaxWidth(), singleLine = false)
            }
            Spacer(Modifier.height(170.dp))
        }
        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().bottomScrim().padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(Modifier.padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.CloudSync, size = 18.dp, tint = Palette.TextDim)
                Spacer(Modifier.width(6.dp))
                Text(stringResource(R.string.offline_ok), style = RottaType.Caption)
            }
            PrimaryButton(stringResource(confirmLabel(form.outcome, pickup)), Icons.TaskAlt, actions.confirm, Modifier.fillMaxWidth(), enabled = !form.busy && form.processing == 0)
        }
    }
}

fun confirmLabel(o: Outcome, pickup: Boolean): Int = when (o) {
    Outcome.DONE -> if (pickup) R.string.confirm_done_pickup else R.string.confirm_done_delivery
    Outcome.PARTIAL -> R.string.confirm_partial
    Outcome.REFUSED -> R.string.confirm_refused
    Outcome.ABSENT -> R.string.confirm_absent
}

@Composable
private fun OutcomeOption(o: Outcome, pickup: Boolean, selected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    val (icon, label) = when (o) {
        Outcome.DONE -> Icons.Inventory2 to if (pickup) R.string.outcome_done_pickup else R.string.outcome_done_delivery
        Outcome.PARTIAL -> Icons.Rule to R.string.outcome_partial
        Outcome.REFUSED -> Icons.Block to R.string.outcome_refused
        Outcome.ABSENT -> Icons.PersonOff to R.string.outcome_absent
    }
    val shape = RoundedCornerShape(20.dp)
    Row(
        modifier.heightIn(min = 56.dp).clip(shape)
            .background(if (selected) Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)) else SolidColor(Color(0x4D040C14)))
            .border(1.dp, Color.White.copy(alpha = if (selected) 0.6f else 0.16f), shape)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val ink = if (selected) Palette.OnPrimary else Palette.Text
        Glyph(icon, size = 22.dp, tint = ink)
        Spacer(Modifier.width(8.dp))
        Text(stringResource(label), style = RottaType.Label.copy(color = ink))
    }
}

@Composable
private fun CodField(expected: Long, form: CompleteForm, cod: TextFieldState, locale: java.util.Locale) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.cod_collected), style = RottaType.Label)
                    Text(stringResource(R.string.cod_expected, UiFormat.euro(expected, locale).removePrefix("€ ")), style = RottaType.Caption)
                }
                Field(cod, stringResource(R.string.cod_collected), KeyboardType.Decimal, maxLength = 20, prefix = "€", modifier = Modifier.width(170.dp), error = form.codError)
            }
            if (form.codError) Text(stringResource(R.string.cod_invalid), style = RottaType.Caption.copy(color = Palette.Danger))
        }
    }
}

@Composable
private fun Field(
    state: TextFieldState,
    label: String,
    type: KeyboardType,
    maxLength: Int,
    modifier: Modifier = Modifier,
    prefix: String? = null,
    singleLine: Boolean = true,
    error: Boolean = false,
) {
    val shape = RoundedCornerShape(18.dp)
    val errorText = stringResource(R.string.cod_invalid)
    Row(
        modifier.heightIn(min = 52.dp).clip(shape).background(Color(0x66040C14))
            .border(1.dp, if (error) Palette.Danger else Color.White.copy(alpha = 0.22f), shape).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (prefix != null) {
            Text(prefix, style = RottaType.Headline.copy(color = Palette.TextDim))
            Spacer(Modifier.width(6.dp))
        }
        BasicTextField(
            state = state,
            inputTransformation = InputTransformation.maxLengthTrim(maxLength),
            lineLimits = if (singleLine) TextFieldLineLimits.SingleLine else TextFieldLineLimits.MultiLine(maxHeightInLines = 5),
            textStyle = (if (prefix != null) RottaType.Figure.copy(textAlign = TextAlign.End) else RottaType.Body.copy(color = Palette.Text)),
            cursorBrush = SolidColor(Palette.Focus),
            keyboardOptions = KeyboardOptions(keyboardType = type),
            modifier = Modifier.weight(1f).semantics {
                contentDescription = label
                if (error) error(errorText)
            },
        )
    }
}

@Composable
private fun Clear(onClick: () -> Unit) {
    Text(
        stringResource(R.string.clear),
        style = RottaType.Caption.copy(color = Palette.Text),
        modifier = Modifier.clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = 0.12f))
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 14.dp, vertical = 8.dp),
    )
}

@Composable
private fun Section(title: String, trailing: (@Composable () -> Unit)? = null, content: @Composable () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 4.dp)) {
                Text(title, style = RottaType.Label, modifier = Modifier.weight(1f).semantics { heading() })
                trailing?.invoke()
            }
            content()
        }
    }
}
