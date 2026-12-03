package eu.carbonstealth.rotta.ui.home

import eu.carbonstealth.rotta.ui.update.InfoCard
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.ChoiceChip
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.LiveDot
import eu.carbonstealth.rotta.ui.components.ResponsiveGroup
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.ThemeMode

@Immutable
data class PrivacyUi(
    val profile: ProfileDto?,
    val session: TrackSessionEntity?,
    val companyName: String,
    val theme: ThemeMode = ThemeMode.LIGHT,
    /** Whether the phone lets the app post notifications (android/SPEC inv. 34). */
    val notificationsOn: Boolean = true,
    val versionName: String = "",
    /** After a manual check: true = this is the latest (inv. 41). */
    val upToDate: Boolean? = null,
)

class PrivacyActions(
    val pause: (String) -> Unit,
    val resume: (String) -> Unit,
    val endTrip: (String) -> Unit,
    val openHistory: () -> Unit,
    val disconnect: () -> Unit,
    val pickTheme: (ThemeMode) -> Unit = {},
    val openNotificationSettings: () -> Unit = {},
    val openTrips: () -> Unit = {},
    val openDeliveries: () -> Unit = {},
    val checkUpdates: () -> Unit = {},
)

/** Transparency for the driver (android/SPEC inv. 20): what is collected, on which basis, who sees it. */
@Composable
fun PrivacyContent(ui: PrivacyUi, actions: PrivacyActions, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(stringResource(R.string.privacy_title), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp, bottom = 4.dp).semantics { heading() })
        StateCard(ui.session, actions)
        RulesCard(ui.profile)
        GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = actions.openHistory), corner = 28.dp) {
            Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.History, size = 26.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.my_positions), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.my_positions_text), style = RottaType.Caption)
                }
                Glyph(Icons.ChevronRight, size = 24.dp, tint = Palette.TextDim)
            }
        }
        if (ui.companyName.isNotBlank()) {
            Text(stringResource(R.string.controller, ui.companyName), style = RottaType.Caption, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
        }
        GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = actions.openTrips), corner = 28.dp) {
            Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.Route, size = 26.dp, tint = Palette.AmberSoft)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.trips_title), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.trips_sub), style = RottaType.Caption)
                }
                Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
            }
        }
        GlassPanel(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = actions.openDeliveries), corner = 28.dp) {
            Row(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Glyph(Icons.DoneAll, size = 26.dp, tint = Palette.Ice)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(stringResource(R.string.deliveries_title), style = RottaType.BodyStrong)
                    Text(stringResource(R.string.deliveries_sub), style = RottaType.Caption)
                }
                Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
            }
        }
        AlertsCard(ui.notificationsOn, actions.openNotificationSettings)
        ThemeCard(ui.theme, actions.pickTheme)
        InfoCard(ui.versionName, ui.upToDate, actions.checkUpdates)
        GlassButton(stringResource(R.string.disconnect), Icons.LinkOff, actions.disconnect, Modifier.fillMaxWidth(), iconTint = Palette.Danger)
        Spacer(Modifier.padding(bottom = 88.dp))
    }
}

@Composable
private fun StateCard(session: TrackSessionEntity?, actions: PrivacyActions) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 32.dp, sheen = true) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            val paused = session?.state == TrackSessionEntity.PAUSED
            Row(verticalAlignment = Alignment.CenterVertically) {
                LiveDot(live = session != null && !paused, size = 16.dp)
                Spacer(Modifier.width(14.dp))
                Column {
                    val title = when {
                        session == null -> R.string.trip_state_off
                        paused -> R.string.trip_state_paused
                        else -> R.string.trip_state_running
                    }
                    Text(stringResource(title), style = RottaType.Title)
                    val sub = if (session != null && !paused) {
                        stringResource(R.string.trip_state_running_since, UiFormat.time(session.startedAt))
                    } else {
                        stringResource(R.string.trip_state_off_text)
                    }
                    Text(sub, style = RottaType.Caption)
                }
            }
            if (session != null) {
                ResponsiveGroup(items = 2, minItemWidth = 170.dp, spacing = 10.dp) { item, _ ->
                    GlassButton(
                        stringResource(if (paused) R.string.action_resume else R.string.action_pause),
                        if (paused) Icons.PlayArrow else Icons.Pause,
                        { if (paused) actions.resume(session.localId) else actions.pause(session.localId) },
                        item,
                    )
                    GlassButton(stringResource(R.string.action_end_trip), Icons.Flag, { actions.endTrip(session.localId) }, item, iconTint = Palette.AmberSoft)
                }
            }
        }
    }
}

@Composable
private fun RulesCard(profile: ProfileDto?) {
    val ctx = LocalContext.current
    val locale = LocalConfiguration.current.locales[0]
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.what_company_sees), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
            if (profile == null || !profile.active) {
                Rule(Icons.LocationOff, stringResource(R.string.rule_no_basis), stringResource(R.string.rule_no_basis_text))
                return@Column
            }
            val minutes = (profile.samplingSeconds + 59) / 60
            Rule(Icons.Route, stringResource(R.string.rule_only_trip), stringResource(R.string.rule_only_trip_text))
            Rule(Icons.PauseCircle, stringResource(R.string.rule_never_pause), stringResource(R.string.rule_never_pause_text))
            Rule(Icons.Timer, pluralStringResource(R.plurals.rule_interval, minutes, minutes), stringResource(R.string.rule_interval_text))
            Rule(Icons.AutoDelete, pluralStringResource(R.plurals.rule_retention, profile.retentionDays, profile.retentionDays), stringResource(R.string.rule_retention_text))
            Rule(Icons.Group, stringResource(R.string.rule_viewers, viewers(profile)), stringResource(R.string.rule_viewers_text))
            RouteRules(profile)
            val basis = basisLabel(profile)
            if (basis != null) {
                val date = Times.parse(profile.legalDate)?.let { UiFormat.date(it, locale) }
                Rule(Icons.Verified, basis, date?.let { stringResource(R.string.basis_date, it) }.orEmpty())
            }
        }
    }
}

/**
 * android/SPEC inv. 45 (server inv. 83): the route, the reasons for reading positions, disciplinary use. Each rule is
 * shown only when the server sent it (an older server sends none of them).
 */
@Composable
private fun RouteRules(profile: ProfileDto) {
    profile.routeView?.let { shown ->
        val route = when {
            !shown -> R.string.rule_route_off
            profile.routeReconstruction == true -> R.string.rule_route_rebuilt
            else -> R.string.rule_route_points
        }
        Rule(if (shown) Icons.Visibility else Icons.VisibilityOff, stringResource(R.string.rule_route), stringResource(route))
    }
    profile.accessPurposes?.let { list ->
        val reasons = purposes(list).ifEmpty { stringResource(R.string.rule_purposes_none) }
        Rule(Icons.Rule, stringResource(R.string.rule_purposes), reasons)
    }
    profile.disciplinaryUse?.let { stated ->
        Rule(
            Icons.ShieldPerson,
            stringResource(R.string.rule_disciplinary),
            stringResource(if (stated) R.string.rule_disciplinary_yes else R.string.rule_disciplinary_no),
        )
    }
}

/**
 * The reasons as one sentence in the app language: the names are lower case, the first letter is raised. A reason
 * this version does not know (a newer server) is "another reason", once — never dropped, so the list is empty only
 * when the server sent none.
 */
@Composable
internal fun purposes(list: List<String>): String {
    val locale = LocalConfiguration.current.locales[0]
    val known = list.mapNotNull { purpose ->
        when (purpose) {
            "OPERATIONS" -> stringResource(R.string.purpose_OPERATIONS)
            "SAFETY" -> stringResource(R.string.purpose_SAFETY)
            "ASSET" -> stringResource(R.string.purpose_ASSET)
            "CUSTOMER_CLAIM" -> stringResource(R.string.purpose_CUSTOMER_CLAIM)
            else -> null
        }
    }
    val other = if (known.size < list.size) listOf(stringResource(R.string.purpose_other)) else emptyList()
    return (known + other).joinToString(", ").replaceFirstChar { it.titlecase(locale) }
}

@Composable
internal fun viewers(profile: ProfileDto): String = profile.liveViewRoles.mapNotNull { role ->
    when (role) {
        "OWNER" -> stringResource(R.string.role_OWNER)
        "ADMIN" -> stringResource(R.string.role_ADMIN)
        "MANAGER" -> stringResource(R.string.role_MANAGER)
        "DISPATCHER" -> stringResource(R.string.role_DISPATCHER)
        else -> null
    }
}.joinToString(", ")

@Composable
internal fun basisLabel(profile: ProfileDto): String? {
    val ref = profile.legalReference.orEmpty()
    return when (profile.legalBasis) {
        "INL_AUTHORIZATION" -> stringResource(R.string.basis_INL_AUTHORIZATION, ref)
        "UNION_AGREEMENT" -> stringResource(R.string.basis_UNION_AGREEMENT, ref)
        else -> null
    }
}

@Composable
private fun Rule(icon: String, title: String, text: String) {
    Row(verticalAlignment = Alignment.Top) {
        Glyph(icon, size = 22.dp, tint = Palette.Ice, modifier = Modifier.padding(top = 1.dp))
        Spacer(Modifier.width(12.dp))
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = RottaType.BodyStrong.copy(fontSize = RottaType.Label.fontSize))
            if (text.isNotEmpty()) Text(text, style = RottaType.Caption)
        }
    }
}

/** „Aspetto“ (android/SPEC inv. 32): light by default, dark, or like the phone. */
@Composable
private fun ThemeCard(current: ThemeMode, pick: (ThemeMode) -> Unit) {
    val options = listOf(
        Triple(ThemeMode.LIGHT, Icons.LightMode, R.string.theme_light),
        Triple(ThemeMode.DARK, Icons.DarkMode, R.string.theme_dark),
        Triple(ThemeMode.SYSTEM, Icons.BrightnessAuto, R.string.theme_system),
    )
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.theme_title), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.padding(horizontal = 4.dp).semantics { heading() })
            ResponsiveGroup(items = 3, minItemWidth = 104.dp, modifier = Modifier.selectableGroup()) { item, _ ->
                options.forEach { (mode, icon, label) ->
                    ChoiceChip(stringResource(label), icon, selected = mode == current, onClick = { pick(mode) }, modifier = item)
                }
            }
        }
    }
}
