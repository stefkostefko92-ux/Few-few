package eu.carbonstealth.rotta.ui.home

import eu.carbonstealth.rotta.ui.update.UpdateOffer
import eu.carbonstealth.rotta.update.InstallOutcome
import eu.carbonstealth.rotta.net.AppReleaseDto
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.data.TripEntity
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.AmberChip
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.LiveDot
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.glass

@Immutable
data class TodayUi(
    val nowMs: Long,
    val initials: String,
    val trip: TripEntity?,
    val stops: List<StopView>,
    val session: TrackSessionEntity?,
    val serviceAlive: Boolean,
    val trackingAllowed: Boolean,
    val pending: Int,
    val online: Boolean,
    val clockWrong: Boolean,
    val demo: Boolean = false,
    /** Office messages not seen yet (android/SPEC inv. 33). */
    val unread: Int = 0,
    /** Android 13+ without the notification permission, not answered yet (android/SPEC inv. 34). */
    val askNotifications: Boolean = false,
    /** Questions of the pre-trip check still to answer for this trip; 0 = nothing to do (inv. 38). */
    val checklistDue: Int = 0,
    /** Km and time to the next stop (inv. 39). */
    val route: RouteEstimate? = null,
    /** The odometer reading still to record for this trip (inv. 40). */
    val odometerDue: OdometerKind? = null,
    /** A newer version on our server, with the last attempt (inv. 41). */
    val update: AppReleaseDto? = null,
    val updating: Boolean = false,
    val updateOutcome: InstallOutcome? = null,
    /** The company's mark after sign-in (inv. 42). */
    val brand: BrandUi? = null,
)

class TodayActions(
    val openStop: (String) -> Unit,
    val navigate: (StopView) -> Unit,
    val startTrip: (String) -> Unit,
    val pause: (String) -> Unit,
    val resume: (String) -> Unit,
    val restartService: (String) -> Unit,
    val endTrip: (String) -> Unit,
    val openPrivacy: () -> Unit,
    val openStops: () -> Unit,
    val openChat: () -> Unit = {},
    val enableNotifications: () -> Unit = {},
    val notificationsLater: () -> Unit = {},
    val openChecklist: () -> Unit = {},
    val openOdometer: () -> Unit = {},
    val installUpdate: () -> Unit = {},
)

@Composable
fun TodayContent(ui: TodayUi, actions: TodayActions, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val locale = LocalConfiguration.current.locales[0]
    BoxWithConstraints(modifier) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).fillMaxWidth().padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                ui.brand?.let { BrandStrip(it) }
                Header(ui, locale, actions.openPrivacy, actions.openChat)
                if (ui.clockWrong) Notice(stringResource(R.string.clock_wrong), Icons.Schedule)
                TrackingCapsule(ui, actions)
                if (ui.checklistDue > 0) ChecklistOffer(ui.checklistDue, actions.openChecklist)
                ui.odometerDue?.let { OdometerOffer(it, actions.openOdometer) }
                ui.update?.let { UpdateOffer(it, ui.updating, ui.updateOutcome, actions.installUpdate) }
                if (ui.askNotifications) AlertsOffer(actions.enableNotifications, actions.notificationsLater)
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 24.dp, bottom = 12.dp)) {
                val open = ui.stops.filter { it.effectiveStatus == "PENDING" }
                val next = open.firstOrNull()
                when {
                    ui.trip == null -> EmptySlab(stringResource(R.string.today_no_trip_title), stringResource(R.string.today_no_trip_text), Icons.Today)
                    next == null -> AllDoneSlab(ui, actions)
                    else -> {
                        NextStopSlab(next, ui.stops.indexOf(next) + 1, ui.stops.size, locale, actions, ui.route)
                        if (open.size > 1) ThenPill(open.drop(1), actions.openStops)
                    }
                }
            }
        }
    }
}

@Composable
private fun Header(ui: TodayUi, locale: java.util.Locale, openPrivacy: () -> Unit, openChat: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
        CircleGlassButton(icon = null, text = ui.initials, label = stringResource(R.string.privacy_title), onClick = openPrivacy)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(UiFormat.dayTitle(ui.nowMs, locale), style = RottaType.Caption)
            val label = ui.trip?.let { it.vehiclePlate ?: it.reference }
            if (label != null) {
                // A plate never breaks in the middle: "FX 391 EY" stays on one line.
                Text(stringResource(R.string.today_trip, label.replace(' ', '\u00A0')), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
            }
        }
        ChatButton(ui.unread, openChat)
        Spacer(Modifier.width(8.dp))
        // In the demo there is no server to sync with: the badge takes the sync pill's place.
        if (ui.demo) AmberChip(stringResource(R.string.demo_badge), Icons.Info) else SyncPill(ui.pending, ui.online)
    }
}

@Composable
private fun SyncPill(pending: Int, online: Boolean) {
    // All sent: a quiet glass dot, so the trip keeps the room. Offline or waiting: the words that need reading.
    if (online && pending == 0) {
        val ok = stringResource(R.string.sync_ok)
        Box(
            Modifier.size(40.dp).glass(CircleShape, LocalBackdrop.current, shadow = 8.dp).semantics { contentDescription = ok },
            contentAlignment = Alignment.Center,
        ) { Glyph(Icons.CloudDone, size = 20.dp, tint = Palette.Ice) }
        return
    }
    val (icon, text) = if (!online) {
        Icons.CloudOff to stringResource(R.string.sync_offline)
    } else {
        Icons.CloudSync to pluralStringResource(R.plurals.sync_pending, pending, pending)
    }
    Row(
        Modifier.heightIn(min = 40.dp).glass(RoundedCornerShape(20.dp), LocalBackdrop.current, shadow = 8.dp).padding(start = 10.dp, end = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(icon, size = 20.dp, tint = Palette.Ice)
        Spacer(Modifier.width(6.dp))
        Text(text, style = RottaType.Label.copy(fontSize = RottaType.Caption.fontSize))
    }
}

@Composable
private fun TrackingCapsule(ui: TodayUi, actions: TodayActions) {
    val res = LocalResources.current
    val s = ui.session
    val trip = ui.trip ?: return
    when {
        s != null && !ui.serviceAlive -> GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Glyph(Icons.Warning, size = 22.dp, tint = Palette.AmberSoft)
                    Spacer(Modifier.width(10.dp))
                    Text(stringResource(R.string.track_stopped_title), style = RottaType.BodyStrong)
                }
                Text(stringResource(R.string.track_stopped_text), style = RottaType.Caption)
                PrimaryButton(stringResource(R.string.action_resume), Icons.PlayArrow, { actions.restartService(s.localId) }, Modifier.fillMaxWidth(), height = 52.dp)
            }
        }
        s != null -> {
            val paused = s.state == TrackSessionEntity.PAUSED
            val title = if (paused) stringResource(R.string.track_paused) else stringResource(R.string.track_running, UiFormat.duration(res, ui.nowMs - s.startedAt))
            val sub = stringResource(if (paused) R.string.track_paused_sub else R.string.track_running_sub)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).glass(RoundedCornerShape(28.dp), LocalBackdrop.current)
                    .clickable(role = Role.Button, onClick = actions.openPrivacy).padding(start = 18.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                LiveDot(live = !paused, size = 10.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(title, style = RottaType.Label)
                    Text(sub, style = RottaType.Caption)
                }
                val toggle = stringResource(if (paused) R.string.action_resume else R.string.action_pause)
                Row(
                    Modifier.size(44.dp).clip(CircleShape).background(Palette.Selected)
                        .clickable(role = Role.Button) { if (paused) actions.resume(s.localId) else actions.pause(s.localId) }
                        .semantics { contentDescription = toggle },
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) { Glyph(if (paused) Icons.PlayArrow else Icons.Pause, size = 22.dp) }
            }
        }
        ui.trackingAllowed && trip.status != "COMPLETED" && trip.status != "CANCELLED" ->
            PrimaryButton(stringResource(R.string.start_trip), Icons.Route, { actions.startTrip(trip.id) }, Modifier.fillMaxWidth(), height = 56.dp)
    }
}

@Composable
internal fun Notice(text: String, icon: String) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Palette.Amber.copy(alpha = 0.14f))
            .border(1.dp, Palette.Amber.copy(alpha = 0.4f), RoundedCornerShape(20.dp)).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(icon, size = 20.dp, tint = Palette.AmberSoft)
        Spacer(Modifier.width(10.dp))
        Text(text, style = RottaType.Caption.copy(color = Palette.Text))
    }
}

@Composable
private fun ThenPill(rest: List<StopView>, onClick: () -> Unit) {
    val cities = rest.mapNotNull { it.city }.distinct().take(2).joinToString(", ").ifEmpty { rest.first().name }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp).glass(RoundedCornerShape(26.dp), LocalBackdrop.current, shadow = 12.dp)
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 18.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Glyph(Icons.Route, size = 20.dp, tint = Palette.TextDim)
        Spacer(Modifier.width(10.dp))
        Text(pluralStringResource(R.plurals.then_more, rest.size, rest.size, cities), style = RottaType.Body.copy(color = Palette.Text), modifier = Modifier.weight(1f))
        Glyph(Icons.ChevronRight, size = 22.dp, tint = Palette.TextDim)
    }
}

@Composable
private fun AllDoneSlab(ui: TodayUi, actions: TodayActions) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Glyph(Icons.TaskAlt, size = 36.dp, tint = Palette.Ok)
            Text(stringResource(R.string.all_done_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
            Text(stringResource(R.string.all_done_text), style = RottaType.Body)
            val s = ui.session
            if (s != null) PrimaryButton(stringResource(R.string.action_end_trip), Icons.Flag, { actions.endTrip(s.localId) }, Modifier.fillMaxWidth())
        }
    }
}

@Composable
internal fun EmptySlab(title: String, text: String, icon: String) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 34.dp, sheen = true) {
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Glyph(icon, size = 34.dp, tint = Palette.Ice)
            Text(title, style = RottaType.Title, modifier = Modifier.semantics { heading() })
            Text(text, style = RottaType.Body)
        }
    }
}

@Composable
internal fun NavigateButton(stop: StopView, navigate: (StopView) -> Unit, modifier: Modifier = Modifier) =
    GlassButton(stringResource(R.string.navigate), Icons.Navigation, { navigate(stop) }, modifier)

/** The way to the office chat, with the count of messages not seen yet (android/SPEC inv. 33). */
@Composable
private fun ChatButton(unread: Int, open: () -> Unit) {
    val label = if (unread > 0) {
        stringResource(R.string.chat_open) + ", " + pluralStringResource(R.plurals.chat_unread, unread, unread)
    } else {
        stringResource(R.string.chat_open)
    }
    Box {
        CircleGlassButton(icon = Icons.Forum, label = label, onClick = open)
        if (unread > 0) {
            Text(
                if (unread > 9) "9+" else unread.toString(),
                style = RottaType.Caption.copy(color = Palette.OnPrimary, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold),
                modifier = Modifier.align(Alignment.TopEnd).clip(CircleShape).background(Palette.Amber).padding(horizontal = 6.dp, vertical = 1.dp)
                    .clearAndSetSemantics { },
            )
        }
    }
}

