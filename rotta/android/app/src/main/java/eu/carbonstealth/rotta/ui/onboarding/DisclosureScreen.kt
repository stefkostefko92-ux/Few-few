package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.home.basisLabel
import eu.carbonstealth.rotta.ui.home.viewers
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/**
 * Prominent disclosure before the system permission dialog (Google Play policy; android/SPEC inv. 14): what is
 * collected, when, how often, for how long and who sees it, from the company's own profile.
 */
@Composable
fun DisclosureContent(profile: ProfileDto, companyName: String, accept: () -> Unit, notNow: () -> Unit) {
    val minutes = (profile.samplingSeconds + 59) / 60
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            GlassPanel(Modifier.fillMaxWidth().padding(top = 8.dp), corner = 34.dp, sheen = true) {
                Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Glyph(Icons.ShieldPerson, size = 36.dp, tint = Palette.AmberSoft)
                    Text(stringResource(R.string.disc_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.disc_lead, companyName), style = RottaType.Body.copy(color = Palette.Text))
                    Point(Icons.Route, stringResource(R.string.disc_when))
                    Point(Icons.Timer, pluralStringResource(R.plurals.disc_interval, minutes, minutes))
                    Point(Icons.AutoDelete, pluralStringResource(R.plurals.disc_retention, profile.retentionDays, profile.retentionDays))
                    Point(Icons.Group, stringResource(R.string.disc_who, viewers(profile)))
                    basisLabel(profile)?.let { Point(Icons.Verified, it) }
                    Point(Icons.Lock, stringResource(R.string.disc_permission))
                }
            }
            Spacer(Modifier.padding(bottom = 150.dp))
        }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton(stringResource(R.string.disc_accept), Icons.Check, accept, Modifier.fillMaxWidth())
            GlassButton(stringResource(R.string.disc_not_now), null, notNow, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun Point(icon: String, text: String) {
    Row(verticalAlignment = Alignment.Top) {
        Glyph(icon, size = 22.dp, tint = Palette.Ice, modifier = Modifier.padding(top = 1.dp))
        Spacer(Modifier.width(12.dp))
        Text(text, style = RottaType.Body.copy(color = Palette.Text))
    }
}
