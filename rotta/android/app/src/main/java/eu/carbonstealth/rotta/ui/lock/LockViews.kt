package eu.carbonstealth.rotta.ui.lock

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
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
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.security.DeviceAuth
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/**
 * The cover over the app while it is locked (android/SPEC inv. 51): opaque, takes every touch, and only the unlock
 * button is reachable. The screen underneath stays composed, so a photo or scan in progress is not lost.
 */
@Composable
fun LockContent(unlock: () -> Unit) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Palette.Night)
            .pointerInput(Unit) { awaitEachGesture { awaitFirstDown().consume() } }
            .padding(16.dp),
        contentAlignment = Alignment.Center,
    ) {
        GlassPanel(Modifier.fillMaxWidth(), corner = 32.dp, sheen = true) {
            Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Glyph(Icons.Lock, size = 40.dp, tint = Palette.AmberSoft)
                Text(stringResource(R.string.lock_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
                Text(stringResource(R.string.lock_text), style = RottaType.Body)
                PrimaryButton(stringResource(R.string.lock_unlock), Icons.Lock, unlock, Modifier.fillMaxWidth())
            }
        }
    }
}

/** „Opzioni“ → „Blocco dell'app“: off by default; without a screen lock on the phone it cannot be turned on. */
@Composable
fun LockCard(enabled: Boolean, available: Boolean, toggle: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Lock, size = 24.dp, tint = if (enabled) Palette.AmberSoft else Palette.TextMid)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.lock_option_title), style = RottaType.BodyStrong, modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.lock_option_text), style = RottaType.Caption)
                }
            }
            when {
                enabled -> GlassButton(stringResource(R.string.lock_turn_off), null, toggle, Modifier.fillMaxWidth(), height = 48.dp)
                available -> GlassButton(stringResource(R.string.lock_turn_on), Icons.Lock, toggle, Modifier.fillMaxWidth(), height = 48.dp)
                else -> Text(stringResource(R.string.lock_needs_screen_lock), style = RottaType.Caption.copy(color = Palette.TextMid))
            }
        }
    }
}

/** The activity's [DeviceAuth] for the screens that turn the lock on; null in previews and tests. */
val LocalDeviceAuth = staticCompositionLocalOf<DeviceAuth?> { null }
