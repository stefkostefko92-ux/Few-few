package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** After a revocation: say how much unsent work is kept, and let the driver choose (android/SPEC inv. 4). */
@Composable
fun RevokedContent(unsent: Int, reactivate: () -> Unit, delete: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.BottomCenter) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
                Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Glyph(Icons.LinkOff, size = 34.dp, tint = Palette.AmberSoft)
                    Text(stringResource(R.string.rev_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
                    val text = if (unsent > 0) pluralStringResource(R.plurals.rev_text, unsent, unsent) else stringResource(R.string.rev_text_none)
                    Text(text, style = RottaType.Body)
                    if (unsent > 0) Text(stringResource(R.string.rev_keep_note), style = RottaType.Caption)
                }
            }
            PrimaryButton(stringResource(R.string.rev_reactivate), Icons.QrCodeScanner, reactivate, Modifier.fillMaxWidth())
            if (unsent > 0) GlassButton(stringResource(R.string.rev_delete), Icons.Delete, delete, Modifier.fillMaxWidth(), iconTint = Palette.Danger)
        }
    }
}
