package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** The five driver languages, named in themselves (android/SPEC inv. 25). */
val AppLanguages = listOf("it" to "Italiano", "bg" to "Български", "en" to "English", "ro" to "Română", "es-419" to "Español (LatAm)")

@Immutable
data class ActivationUi(val language: String, val typing: Boolean, val busy: Boolean, val error: Int?)

class ActivationActions(
    val pickLanguage: (String) -> Unit,
    val scan: () -> Unit,
    val startTyping: () -> Unit,
    val submit: () -> Unit,
    val cancelTyping: () -> Unit,
    /** Null where the build has no demo (release for customers). */
    val demo: (() -> Unit)? = null,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ActivationContent(ui: ActivationUi, code: TextFieldState, actions: ActivationActions) {
    BoxWithConstraints {
        Column(
            Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).fillMaxWidth().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.padding(top = 24.dp, start = 12.dp, end = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(14.dp).shadow(12.dp, CircleShape, ambientColor = Palette.Amber, spotColor = Palette.Amber).clip(CircleShape).background(Palette.Amber))
                    Spacer(Modifier.width(10.dp))
                    Text(stringResource(R.string.app_name), style = RottaType.Display)
                }
                Text(stringResource(R.string.act_title), style = RottaType.Title, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                Text(stringResource(R.string.act_lead), style = RottaType.Body)
            }
            if (!ui.typing) Viewfinder(Modifier.align(Alignment.CenterHorizontally).padding(vertical = 16.dp))
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(bottom = 16.dp)) {
                GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(stringResource(R.string.act_language), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.padding(horizontal = 4.dp))
                        FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            AppLanguages.forEach { (tag, name) -> LanguageChip(name, tag, tag == ui.language) { actions.pickLanguage(tag) } }
                        }
                    }
                }
                if (ui.typing) CodeEntry(code)
                ui.error?.let { Text(stringResource(it), style = RottaType.Caption.copy(color = Palette.Danger), modifier = Modifier.padding(horizontal = 12.dp)) }
                Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Glyph(Icons.Lock, size = 18.dp, tint = Palette.TextDim)
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.act_note), style = RottaType.Caption)
                }
                if (ui.typing) {
                    PrimaryButton(stringResource(if (ui.busy) R.string.act_working else R.string.act_confirm), Icons.Check, actions.submit, Modifier.fillMaxWidth(), enabled = !ui.busy)
                    GlassButton(stringResource(R.string.cancel), null, actions.cancelTyping, Modifier.fillMaxWidth())
                } else {
                    PrimaryButton(stringResource(if (ui.busy) R.string.act_working else R.string.act_scan), Icons.QrCodeScanner, actions.scan, Modifier.fillMaxWidth(), enabled = !ui.busy)
                    GlassButton(stringResource(R.string.act_type), Icons.Keyboard, actions.startTyping, Modifier.fillMaxWidth())
                    actions.demo?.let { demo ->
                        GlassButton(stringResource(R.string.act_demo), Icons.PlayArrow, demo, Modifier.fillMaxWidth(), iconTint = Palette.AmberSoft)
                        Text(stringResource(R.string.act_demo_note), style = RottaType.Caption, modifier = Modifier.padding(horizontal = 12.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun Viewfinder(modifier: Modifier) {
    GlassPanel(modifier.size(200.dp), corner = 36.dp, sheen = true) {
        Canvas(Modifier.matchParentSize().padding(24.dp)) {
            val l = 44.dp.toPx()
            val r = 18.dp.toPx()
            val stroke = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round)
            for ((sx, sy) in listOf(0f to 0f, 1f to 0f, 0f to 1f, 1f to 1f)) {
                val x0 = sx * size.width
                val y0 = sy * size.height
                val dx = if (sx == 0f) 1f else -1f
                val dy = if (sy == 0f) 1f else -1f
                val corner = Path().apply {
                    moveTo(x0, y0 + dy * l)
                    lineTo(x0, y0 + dy * r)
                    quadraticTo(x0, y0, x0 + dx * r, y0)
                    lineTo(x0 + dx * l, y0)
                }
                drawPath(corner, Palette.Amber, style = stroke)
            }
        }
        Glyph(Icons.QrCode2, size = 64.dp, tint = Palette.Text.copy(alpha = 0.55f), modifier = Modifier.align(Alignment.Center))
    }
}

@Composable
private fun LanguageChip(name: String, tag: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Text(
        name,
        style = RottaType.Label.copy(color = if (selected) Palette.OnPrimary else Palette.Text, localeList = LocaleList(tag)),
        modifier = Modifier.heightIn(min = 44.dp).clip(shape)
            .background(if (selected) Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)) else SolidColor(Color(0x52040C14)))
            .border(1.dp, Color.White.copy(alpha = if (selected) 0.6f else 0.18f), shape)
            .selectable(selected, role = Role.RadioButton, onClick = onClick).padding(horizontal = 16.dp, vertical = 11.dp),
    )
}

@Composable
private fun CodeEntry(code: TextFieldState) {
    val label = stringResource(R.string.act_code_label)
    GlassPanel(Modifier.fillMaxWidth(), corner = 24.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(label, style = RottaType.Label)
            BasicTextField(
                state = code,
                inputTransformation = InputTransformation.maxLengthTrim(200),
                textStyle = RottaType.Body.copy(color = Palette.Text),
                cursorBrush = SolidColor(Palette.Focus),
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(16.dp)).background(Color(0x66040C14))
                    .padding(12.dp).semantics { contentDescription = label },
            )
        }
    }
}
