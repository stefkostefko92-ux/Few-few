package eu.carbonstealth.rotta.ui.update

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.net.AppReleaseDto
import eu.carbonstealth.rotta.update.InstallOutcome
import eu.carbonstealth.rotta.update.UpdateCheck
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** The words for what happened to the last attempt; null while nothing went wrong. */
@Composable
private fun outcomeText(outcome: InstallOutcome?): String? = when (outcome) {
    InstallOutcome.NeedsPermission -> stringResource(R.string.update_permission)
    InstallOutcome.Offline -> stringResource(R.string.update_offline)
    InstallOutcome.BadChecksum, InstallOutcome.BadSigner -> stringResource(R.string.update_bad)
    InstallOutcome.WrongVersion -> stringResource(R.string.update_wrong_version)
    else -> null
}

/** Below the supported minimum: nothing else until the update (android/SPEC inv. 41). */
@Composable
fun UpdateRequiredContent(release: AppReleaseDto, busy: Boolean, outcome: InstallOutcome?, install: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
        GlassPanel(Modifier.fillMaxWidth(), corner = 32.dp, sheen = true) {
            Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Glyph(Icons.SystemUpdate, size = 40.dp, tint = Palette.AmberSoft)
                Text(stringResource(R.string.update_required_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.update_required_text, release.versionName), style = RottaType.Body)
                outcomeText(outcome)?.let { Text(it, style = RottaType.Body.copy(color = Palette.Danger)) }
                PrimaryButton(
                    stringResource(if (busy) R.string.update_downloading else R.string.update_now),
                    Icons.SystemUpdate,
                    install,
                    Modifier.fillMaxWidth(),
                    enabled = !busy,
                )
            }
        }
    }
}

/** "Oggi": a newer version is ready on our server. */
@Composable
fun UpdateOffer(release: AppReleaseDto, busy: Boolean, outcome: InstallOutcome?, install: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.SystemUpdate, size = 24.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.update_available_title, release.versionName), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.update_available_text), style = RottaType.Caption)
                }
            }
            outcomeText(outcome)?.let { Text(it, style = RottaType.Caption.copy(color = Palette.Danger)) }
            PrimaryButton(
                stringResource(if (busy) R.string.update_downloading else R.string.update_now),
                Icons.SystemUpdate,
                install,
                Modifier.fillMaxWidth(),
                enabled = !busy,
                height = 48.dp,
            )
        }
    }
}

/** Privacy → "Informazioni": the version on the phone and a manual check; without `check` (Google Play) — a note. */
@Composable
fun InfoCard(versionName: String, checked: UpdateCheck?, check: (() -> Unit)?) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Info, size = 24.dp, tint = Palette.Ice)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.info_title), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.info_version, versionName), style = RottaType.Caption)
                }
            }
            when (checked) {
                UpdateCheck.UpToDate -> Text(stringResource(R.string.info_uptodate), style = RottaType.Caption.copy(color = Palette.TextMid))
                UpdateCheck.Failed -> Text(
                    stringResource(R.string.info_check_failed),
                    style = RottaType.Caption.copy(color = Palette.Danger),
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
                UpdateCheck.Newer, null -> Unit
            }
            if (check != null) {
                GlassButton(stringResource(R.string.info_check), null, check, Modifier.fillMaxWidth(), height = 48.dp)
            } else {
                Text(stringResource(R.string.info_play), style = RottaType.Caption.copy(color = Palette.TextMid))
            }
        }
    }
}
