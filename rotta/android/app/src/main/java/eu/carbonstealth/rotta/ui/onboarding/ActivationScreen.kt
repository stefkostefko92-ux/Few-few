package eu.carbonstealth.rotta.ui.onboarding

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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.KeyboardActionHandler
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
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
    val login: () -> Unit,
    val scan: () -> Unit,
    val startTyping: () -> Unit,
    val submit: () -> Unit,
    val cancelTyping: () -> Unit,
    /** Null where the build has no demo (release for customers). */
    val demo: (() -> Unit)? = null,
)

/** Email and password first; the office code (QR or typed) and the demo below (android/SPEC inv. 29). */
@Composable
fun ActivationContent(ui: ActivationUi, fields: LoginFields, actions: ActivationActions) {
    BoxWithConstraints {
        Column(
            Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).fillMaxWidth().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.padding(top = 24.dp, start = 12.dp, end = 12.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(14.dp).shadow(12.dp, CircleShape, ambientColor = Palette.Amber, spotColor = Palette.Amber).clip(CircleShape).background(Palette.Amber))
                    Spacer(Modifier.width(10.dp))
                    Text(stringResource(R.string.app_name), style = RottaType.Display)
                }
                val title = if (ui.typing) R.string.act_title else R.string.login_title
                val lead = if (ui.typing) R.string.act_lead else R.string.login_lead
                Text(stringResource(title), style = RottaType.Title, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                Text(stringResource(lead), style = RottaType.Body)
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(bottom = 16.dp)) {
                LanguagePanel(ui.language, actions.pickLanguage)
                if (ui.typing) CodeForm(ui, fields.code, actions) else LoginForm(ui, fields, actions)
            }
        }
    }
}

/** The text fields of the screen, owned by the view model so they survive rotation. */
class LoginFields(val email: TextFieldState, val password: TextFieldState, val code: TextFieldState)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LanguagePanel(language: String, pick: (String) -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.act_language), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.padding(horizontal = 4.dp))
            FlowRow(Modifier.selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                AppLanguages.forEach { (tag, name) -> LanguageChip(name, tag, tag == language) { pick(tag) } }
            }
        }
    }
}

@Composable
private fun LoginForm(ui: ActivationUi, fields: LoginFields, actions: ActivationActions) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp, sheen = true) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            EmailField(fields.email)
            SecretField(fields.password, stringResource(R.string.login_password), last = true, onDone = actions.login)
        }
    }
    ui.error?.let { ErrorLine(it) }
    PrimaryButton(stringResource(if (ui.busy) R.string.login_working else R.string.login_submit), Icons.Lock, actions.login, Modifier.fillMaxWidth(), enabled = !ui.busy)
    Text(stringResource(R.string.login_or), style = RottaType.Caption.copy(color = Palette.TextMid), modifier = Modifier.padding(start = 12.dp, end = 12.dp, top = 6.dp))
    ResponsiveGroup(items = 2, minItemWidth = 200.dp) { item, _ ->
        GlassButton(stringResource(R.string.act_scan), Icons.QrCodeScanner, actions.scan, item)
        GlassButton(stringResource(R.string.act_type), Icons.Keyboard, actions.startTyping, item)
    }
    actions.demo?.let { demo ->
        GlassButton(stringResource(R.string.act_demo), Icons.PlayArrow, demo, Modifier.fillMaxWidth(), iconTint = Palette.AmberSoft)
        Text(stringResource(R.string.act_demo_note), style = RottaType.Caption, modifier = Modifier.padding(horizontal = 12.dp))
    }
}

@Composable
private fun CodeForm(ui: ActivationUi, code: TextFieldState, actions: ActivationActions) {
    CodeEntry(code, actions.submit)
    ui.error?.let { ErrorLine(it) }
    Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Glyph(Icons.Lock, size = 18.dp, tint = Palette.TextDim)
        Spacer(Modifier.width(6.dp))
        Text(stringResource(R.string.act_note), style = RottaType.Caption)
    }
    PrimaryButton(stringResource(if (ui.busy) R.string.act_working else R.string.act_confirm), Icons.Check, actions.submit, Modifier.fillMaxWidth(), enabled = !ui.busy)
    GlassButton(stringResource(R.string.cancel), null, actions.cancelTyping, Modifier.fillMaxWidth())
}

@Composable
internal fun ErrorLine(text: Int) {
    // Polite live region: TalkBack reads the error after "Accedi" while the focus stays on the button.
    Row(
        Modifier.padding(horizontal = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Glyph(Icons.Error, size = 18.dp, tint = Palette.Danger)
        Text(stringResource(text), style = RottaType.Caption.copy(color = Palette.Danger))
    }
}

@Composable
private fun LanguageChip(name: String, tag: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Text(
        name,
        style = RottaType.Label.copy(color = if (selected) Palette.OnPrimary else Palette.Text, localeList = LocaleList(tag)),
        modifier = Modifier.heightIn(min = 48.dp).clip(shape)
            .background(if (selected) Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)) else SolidColor(Palette.WellSoft))
            .border(1.dp, if (selected) Color.White.copy(alpha = 0.6f) else Palette.Hairline, shape)
            .selectable(selected, role = Role.RadioButton, onClick = onClick).padding(horizontal = 16.dp, vertical = 11.dp),
    )
}

@Composable
private fun CodeEntry(code: TextFieldState, submit: () -> Unit) {
    val label = stringResource(R.string.act_code_label)
    GlassPanel(Modifier.fillMaxWidth(), corner = 24.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(label, style = RottaType.Label)
            BasicTextField(
                state = code,
                inputTransformation = InputTransformation.maxLengthTrim(200),
                textStyle = RottaType.Body.copy(color = Palette.Text),
                cursorBrush = SolidColor(Palette.Focus),
                // The code is a base64url secret: no capitals, no autocorrect, Done sends it.
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.None,
                    autoCorrectEnabled = false,
                    keyboardType = KeyboardType.Ascii,
                    imeAction = ImeAction.Done,
                ),
                onKeyboardAction = KeyboardActionHandler { submit() },
                lineLimits = TextFieldLineLimits.SingleLine,
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(RoundedCornerShape(16.dp)).background(Palette.Well)
                    .padding(12.dp).semantics { contentDescription = label },
            )
        }
    }
}
