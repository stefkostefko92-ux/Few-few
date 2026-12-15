package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicSecureTextField
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.KeyboardActionHandler
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** Text fields of the sign-in screens: a label above, a dark well with an icon, large touch targets (inv. 26). */

private val WellShape = RoundedCornerShape(18.dp)

@Composable
private fun FieldFrame(
    label: String,
    icon: String,
    modifier: Modifier,
    trailing: (@Composable () -> Unit)? = null,
    content: @Composable (Modifier) -> Unit,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.padding(horizontal = 4.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).clip(WellShape).background(Palette.Well)
                .border(1.dp, Palette.Hairline, WellShape).padding(start = 14.dp, end = if (trailing == null) 14.dp else 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Glyph(icon, size = 20.dp, tint = Palette.TextDim)
            content(Modifier.weight(1f).padding(vertical = 14.dp))
            trailing?.invoke()
        }
    }
}

@Composable
fun EmailField(state: TextFieldState, modifier: Modifier = Modifier) {
    val label = stringResource(R.string.login_email)
    FieldFrame(label, Icons.Mail, modifier) { inner ->
        BasicTextField(
            state = state,
            inputTransformation = InputTransformation.maxLengthTrim(254),
            textStyle = RottaType.Body.copy(color = Palette.Text),
            cursorBrush = SolidColor(Palette.Focus),
            lineLimits = TextFieldLineLimits.SingleLine,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.None,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Email,
                imeAction = ImeAction.Next,
            ),
            modifier = inner.semantics {
                contentDescription = label
                contentType = ContentType.EmailAddress + ContentType.Username
            },
        )
    }
}

/**
 * A hidden password (android/SPEC inv. 29): the last typed character shows briefly, the eye shows it all.
 * [newPassword] tells the password manager to offer a strong one instead of filling the old.
 */
@Composable
fun SecretField(
    state: TextFieldState,
    label: String,
    modifier: Modifier = Modifier,
    newPassword: Boolean = false,
    last: Boolean = false,
    onDone: (() -> Unit)? = null,
) {
    var visible by rememberSaveable { mutableStateOf(false) }
    val toggle = stringResource(if (visible) R.string.login_hide else R.string.login_show)
    val eye: @Composable () -> Unit = {
        Box(
            Modifier.size(48.dp).clip(CircleShape).clickable(role = Role.Button) { visible = !visible }
                .semantics { contentDescription = toggle },
            contentAlignment = Alignment.Center,
        ) {
            Glyph(if (visible) Icons.VisibilityOff else Icons.Visibility, size = 20.dp, tint = Palette.TextMid)
        }
    }
    FieldFrame(label, Icons.Password, modifier, trailing = eye) { inner ->
        BasicSecureTextField(
            state = state,
            inputTransformation = InputTransformation.maxLengthTrim(256),
            textStyle = RottaType.Body.copy(color = Palette.Text),
            cursorBrush = SolidColor(Palette.Focus),
            textObfuscationMode = if (visible) TextObfuscationMode.Visible else TextObfuscationMode.RevealLastTyped,
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Password,
                imeAction = if (last) ImeAction.Done else ImeAction.Next,
            ),
            onKeyboardAction = if (last && onDone != null) KeyboardActionHandler { onDone() } else null,
            modifier = inner.semantics {
                contentDescription = label
                contentType = if (newPassword) ContentType.NewPassword else ContentType.Password
            },
        )
    }
}

/** One live rule under the new password: a check when it holds, an empty circle when not. */
@Composable
fun RuleRow(text: String, ok: Boolean) {
    // The icon is hidden from TalkBack, so the state is said in words: "At least 12 characters, met".
    val state = stringResource(if (ok) R.string.rule_met else R.string.rule_unmet)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.padding(horizontal = 4.dp).semantics(mergeDescendants = true) { stateDescription = state },
    ) {
        Glyph(if (ok) Icons.CheckCircle else Icons.RadioButtonUnchecked, size = 18.dp, tint = if (ok) Palette.Ok else Palette.TextDim)
        Text(text, style = RottaType.Caption.copy(color = if (ok) Palette.Text else Palette.TextMid))
    }
}
