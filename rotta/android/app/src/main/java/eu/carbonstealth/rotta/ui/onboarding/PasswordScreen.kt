package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.PasswordRules.Problem
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

@Immutable
data class PasswordUi(val problems: Set<Problem>, val busy: Boolean, val error: Int?)

/** The three fields of the change, owned by the view model. */
class PasswordFields(val current: TextFieldState, val fresh: TextFieldState, val confirm: TextFieldState)

/**
 * The only screen while the temporary password is in use (android/SPEC inv. 30). The rules update as the driver
 * types; „Salva“ waits until all of them hold. „Esci“ signs the phone out.
 */
@Composable
fun PasswordContent(ui: PasswordUi, driverName: String, fields: PasswordFields, save: () -> Unit, logout: () -> Unit) {
    BoxWithConstraints {
        Column(
            Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).fillMaxWidth().padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.padding(top = 32.dp, start = 12.dp, end = 12.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(driverName, style = RottaType.Label.copy(color = Palette.AmberSoft))
                Text(stringResource(R.string.pw_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.pw_lead), style = RottaType.Body)
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(bottom = 16.dp)) {
                GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp, sheen = true) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        SecretField(fields.current, stringResource(R.string.pw_current))
                        SecretField(fields.fresh, stringResource(R.string.pw_new), newPassword = true)
                        SecretField(fields.confirm, stringResource(R.string.pw_confirm), newPassword = true, last = true, onDone = save)
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(top = 4.dp)) {
                            RuleRow(stringResource(R.string.pw_rule_length), Problem.TOO_SHORT !in ui.problems && Problem.TOO_LONG !in ui.problems)
                            RuleRow(stringResource(R.string.pw_rule_match), Problem.MISMATCH !in ui.problems && fields.fresh.text.isNotEmpty())
                            RuleRow(stringResource(R.string.pw_rule_diff), Problem.SAME !in ui.problems && Problem.CURRENT_MISSING !in ui.problems)
                        }
                    }
                }
                ui.error?.let { ErrorLine(it) }
                PrimaryButton(
                    stringResource(if (ui.busy) R.string.pw_saving else R.string.pw_save),
                    Icons.LockReset,
                    save,
                    Modifier.fillMaxWidth(),
                    enabled = !ui.busy && ui.problems.isEmpty(),
                )
                GlassButton(stringResource(R.string.pw_logout), Icons.Logout, logout, Modifier.fillMaxWidth())
            }
        }
    }
}
