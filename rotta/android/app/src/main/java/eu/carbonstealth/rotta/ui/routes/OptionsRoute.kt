package eu.carbonstealth.rotta.ui.routes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.BuildConfig
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.Intents
import eu.carbonstealth.rotta.ui.home.OptionsActions
import eu.carbonstealth.rotta.ui.home.OptionsContent
import eu.carbonstealth.rotta.ui.home.OptionsUi

/** „Opzioni“ (android/SPEC inv. 46): the run and the privacy rules first, then the app's settings. */
@Composable
fun OptionsRoute(
    app: AppViewModel,
    profile: ProfileDto?,
    session: TrackSessionEntity?,
    companyName: String,
    notificationsOn: Boolean,
    endTrip: (String) -> Unit,
    openHistory: () -> Unit,
    openHoursInfo: () -> Unit,
    disconnect: () -> Unit,
) {
    val ctx = LocalContext.current
    val theme by app.theme.collectAsStateWithLifecycle()
    val updateCheck by app.updateCheck.collectAsStateWithLifecycle()
    val hoursOn by app.hoursEnabled.collectAsStateWithLifecycle()
    OptionsContent(
        OptionsUi(profile, session, companyName, theme, notificationsOn, versionName = BuildConfig.VERSION_NAME, updateCheck = updateCheck, hoursInfo = hoursOn),
        OptionsActions(
            pause = { app.pause(it) },
            resume = { app.resume(it) },
            endTrip = endTrip,
            openHistory = openHistory,
            disconnect = disconnect,
            pickTheme = { app.setTheme(it) },
            openNotificationSettings = { Intents.notificationSettings(ctx) },
            checkUpdates = { app.checkUpdates() },
            openHoursInfo = openHoursInfo,
        ),
    )
}
