package eu.carbonstealth.rotta.ui.odometer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.KeyboardActionHandler
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.text.input.then
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** Only digits, up to 7 of them: an odometer, not a free text (android/SPEC inv. 40). */
private val Digits = InputTransformation { if (!asCharSequence().all(Char::isDigit)) revertAllChanges() }

/** The odometer at the start or at the end of the trip; "Non ora" skips it for this run of the app. */
@Composable
fun OdometerDialog(kind: OdometerKind, km: TextFieldState, invalid: Boolean, save: () -> Unit, skip: () -> Unit) {
    val title = stringResource(if (kind == OdometerKind.START) R.string.odo_title_start else R.string.odo_title_end)
    // A stray tap on the map must not skip the reading: only "Non ora" or Back do (android/SPEC inv. 2).
    GlassDialog(title, skip, dismissOnScrim = false) {
        Text(stringResource(R.string.odo_lead), style = RottaType.Body)
        val label = stringResource(R.string.odo_hint)
        val shape = RoundedCornerShape(18.dp)
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).clip(shape).background(Palette.Well)
                .border(1.dp, if (invalid) Palette.Danger else Palette.Hairline, shape).padding(horizontal = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f)) {
                if (km.text.isEmpty()) Text(label, style = RottaType.Figure.copy(color = Palette.TextDim))
                BasicTextField(
                    state = km,
                    inputTransformation = InputTransformation.maxLengthTrim(7).then(Digits),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                    onKeyboardAction = KeyboardActionHandler { if (km.text.isNotEmpty()) save() },
                    textStyle = RottaType.Figure.copy(color = Palette.Text),
                    cursorBrush = SolidColor(Palette.Focus),
                    lineLimits = TextFieldLineLimits.SingleLine,
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
                )
            }
            Spacer(Modifier.width(8.dp))
            Text("km", style = RottaType.BodyStrong.copy(color = Palette.TextMid))
        }
        if (invalid) Text(stringResource(R.string.odo_invalid), style = RottaType.Caption.copy(color = Palette.Danger))
        PrimaryButton(stringResource(R.string.odo_save), Icons.Check, save, Modifier.fillMaxWidth(), enabled = km.text.isNotEmpty(), height = 56.dp)
        GlassButton(stringResource(R.string.disc_not_now), null, skip, Modifier.fillMaxWidth())
    }
}
