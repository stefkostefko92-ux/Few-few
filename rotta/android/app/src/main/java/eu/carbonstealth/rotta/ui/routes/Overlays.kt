package eu.carbonstealth.rotta.ui.routes

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.Modal
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import kotlinx.coroutines.delay

/** A short notice at the top, read out by TalkBack, gone after a few seconds. */
@Composable
fun BoxScope.MessageOverlay(app: AppViewModel) {
    val message by app.message.collectAsStateWithLifecycle()
    val res = message ?: return
    LaunchedEffect(res) {
        delay(4_500)
        app.say(null)
    }
    GlassPanel(
        Modifier.align(Alignment.TopCenter).padding(12.dp).fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
        corner = 22.dp,
    ) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(Icons.Info, size = 22.dp, tint = Palette.AmberSoft)
            Spacer(Modifier.width(10.dp))
            Text(stringResource(res), style = RottaType.Body.copy(color = Palette.Text))
        }
    }
}

/**
 * In-tree dialog: a scrim over the map and a glass card; Back closes it, and so does a tap on the scrim unless the
 * dialog holds typed input ([dismissOnScrim] = false: a stray tap with gloves must not lose it). It is drawn in the
 * screen's [Modal] layer, so TalkBack reaches only the dialog while it is open (android/SPEC inv. 26). The scrim and
 * the card take taps without being buttons: TalkBack finds no empty control there.
 */
@Composable
fun GlassDialog(title: String, onDismiss: () -> Unit, dismissOnScrim: Boolean = true, content: @Composable () -> Unit) {
    BackHandler(onBack = onDismiss)
    val dismiss by rememberUpdatedState(onDismiss)
    Modal {
        Box(
            Modifier.fillMaxSize().background(Palette.NightDeep.copy(alpha = 0.72f))
                .pointerInput(dismissOnScrim) { detectTapGestures { if (dismissOnScrim) dismiss() } },
            contentAlignment = Alignment.Center,
        ) {
            GlassPanel(
                Modifier.padding(20.dp).fillMaxWidth().pointerInput(Unit) { detectTapGestures { } }
                    .semantics { paneTitle = title },
                corner = 32.dp,
                sheen = true,
            ) {
                Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(title, style = RottaType.Title, modifier = Modifier.semantics { heading() })
                    content()
                }
            }
        }
    }
}

/** The stop left the trip while it was open (the office removed it): say so and offer the way back. */
@Composable
fun BoxScope.StopGone(back: () -> Unit) {
    Column(
        Modifier.align(Alignment.BottomCenter).padding(16.dp).fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        GlassPanel(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, corner = 30.dp, sheen = true) {
            Row(Modifier.padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Info, size = 26.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.stop_gone), style = RottaType.Body)
            }
        }
        PrimaryButton(stringResource(R.string.back), Icons.ArrowBack, back, Modifier.fillMaxWidth(), height = 56.dp)
    }
}

/** Deleting what a revoked phone still keeps cannot be undone: say how much and ask once more (android/SPEC inv. 4). */
@Composable
fun DiscardKeptDialog(unsent: Int, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    GlassDialog(stringResource(R.string.rev_delete_title), onDismiss) {
        Text(pluralStringResource(R.plurals.disconnect_unsent, unsent, unsent), style = RottaType.Body.copy(color = Palette.Danger))
        PrimaryButton(stringResource(R.string.rev_delete), Icons.Delete, onConfirm, Modifier.fillMaxWidth(), height = 56.dp)
        GlassButton(stringResource(R.string.cancel), null, onDismiss, Modifier.fillMaxWidth())
    }
}

@Composable
fun DisconnectDialog(unsent: Int, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    GlassDialog(stringResource(R.string.disconnect_confirm_title), onDismiss) {
        Text(stringResource(R.string.disconnect_confirm_text), style = RottaType.Body)
        if (unsent > 0) Text(pluralStringResource(R.plurals.disconnect_unsent, unsent, unsent), style = RottaType.Body.copy(color = Palette.Danger))
        PrimaryButton(stringResource(R.string.disconnect_ok), Icons.LinkOff, onConfirm, Modifier.fillMaxWidth(), height = 56.dp)
        GlassButton(stringResource(R.string.cancel), null, onDismiss, Modifier.fillMaxWidth())
    }
}

@Composable
fun ApproximateDialog(openSettings: () -> Unit, onDismiss: () -> Unit) =
    SettingsDialog(R.string.approx_title, R.string.approx_text, openSettings, onDismiss)

/** A permission only the system settings can change now: say what and open them. */
@Composable
fun SettingsDialog(title: Int, text: Int, openSettings: () -> Unit, onDismiss: () -> Unit) {
    GlassDialog(stringResource(title), onDismiss) {
        Text(stringResource(text), style = RottaType.Body)
        PrimaryButton(stringResource(R.string.open_settings), Icons.Info, openSettings, Modifier.fillMaxWidth(), height = 56.dp)
        GlassButton(stringResource(R.string.cancel), null, onDismiss, Modifier.fillMaxWidth())
    }
}
