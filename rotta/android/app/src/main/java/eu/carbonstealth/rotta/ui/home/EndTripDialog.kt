package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.RottaType

/** „Fine viaggio“ is not undone from the phone: the screen button and the notification both ask here first. */
@Composable
fun EndTripDialog(onConfirm: () -> Unit, onDismiss: () -> Unit) {
    GlassDialog(stringResource(R.string.end_trip_confirm_title), onDismiss) {
        Text(stringResource(R.string.end_trip_confirm_text), style = RottaType.Body)
        PrimaryButton(stringResource(R.string.action_end_trip), Icons.Flag, onConfirm, Modifier.fillMaxWidth(), height = 56.dp)
        GlassButton(stringResource(R.string.cancel), null, onDismiss, Modifier.fillMaxWidth())
    }
}
