package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.clickable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** "Oggi" offers alerts once, in words, before the system dialog (android/SPEC inv. 34). */
@Composable
internal fun AlertsOffer(enable: () -> Unit, later: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.NotificationsActive, size = 24.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.notif_offer_title), style = RottaType.BodyStrong, modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.notif_offer_text), style = RottaType.Caption)
                }
            }
            ResponsiveGroup(items = 2, minItemWidth = 140.dp) { item, _ ->
                GlassButton(stringResource(R.string.disc_not_now), null, later, item, height = 48.dp)
                PrimaryButton(stringResource(R.string.notif_offer_enable), Icons.NotificationsActive, enable, item, height = 48.dp)
            }
        }
    }
}

/** The pre-trip check is still to do for today's trip (android/SPEC inv. 38). */
@Composable
internal fun ChecklistOffer(questions: Int, open: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 18.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(Icons.Rule, size = 24.dp, tint = Palette.AmberSoft)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.checklist_title), style = RottaType.BodyStrong)
                Text(pluralStringResource(R.plurals.checklist_due, questions, questions), style = RottaType.Caption)
            }
            Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
        }
    }
}

/** The odometer at the start or at the end is still to record (android/SPEC inv. 40). */
@Composable
internal fun OdometerOffer(kind: OdometerKind, open: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open), corner = 28.dp) {
        Row(Modifier.padding(horizontal = 18.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(Icons.Speed, size = 24.dp, tint = Palette.AmberSoft)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(if (kind == OdometerKind.START) R.string.odo_card_start else R.string.odo_card_end), style = RottaType.BodyStrong)
                Text(stringResource(R.string.odo_card_text), style = RottaType.Caption)
            }
            Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
        }
    }
}

/** A trip is under way and the shift is not started: a reminder with the way to „Ore“, nothing is stopped (inv. 48). */
@Composable
internal fun ShiftReminder(open: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Schedule, size = 24.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.shift_reminder_title), style = RottaType.BodyStrong, modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.shift_reminder_text), style = RottaType.Caption)
                }
            }
            GlassButton(stringResource(R.string.shift_reminder_open), Icons.Schedule, open, Modifier.fillMaxWidth(), height = 48.dp)
        }
    }
}

/** Privacy: whether alerts are on, and the way to the phone's settings for them. */
@Composable
internal fun AlertsCard(on: Boolean, openSettings: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(
                    if (on) Icons.NotificationsActive else Icons.NotificationsOff,
                    size = 24.dp,
                    tint = if (on) Palette.AmberSoft else Palette.Danger,
                )
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.privacy_notif_title), style = RottaType.BodyStrong, modifier = Modifier.semantics { heading() })
                    Text(stringResource(if (on) R.string.privacy_notif_on else R.string.privacy_notif_off), style = RottaType.Caption)
                }
            }
            GlassButton(stringResource(R.string.privacy_notif_settings), null, openSettings, Modifier.fillMaxWidth(), height = 48.dp)
        }
    }
}
