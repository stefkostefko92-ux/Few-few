package eu.carbonstealth.rotta.ui.routes

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.currentStateAsState
import eu.carbonstealth.rotta.BuildConfig
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.lock.LocalDeviceAuth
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
    val auth = LocalDeviceAuth.current
    val lockOn by app.lockEnabled.collectAsStateWithLifecycle()
    // Read again on every return: the driver may have just set a screen lock in the phone's settings.
    val lifecycleState by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    val lockAvailable = remember(lifecycleState) { auth?.available() == true }
    val lockTitle = stringResource(R.string.lock_option_title)
    OptionsContent(
        OptionsUi(
            profile, session, companyName, theme, notificationsOn, versionName = BuildConfig.VERSION_NAME, updateCheck = updateCheck,
            selfUpdate = BuildConfig.SELF_UPDATE, hoursInfo = hoursOn, lockEnabled = lockOn, lockAvailable = lockAvailable,
        ),
        OptionsActions(
            pause = { app.pause(it) },
            resume = { app.resume(it) },
            endTrip = endTrip,
            openHistory = openHistory,
            disconnect = disconnect,
            pickTheme = { app.setTheme(it) },
            openNotificationSettings = { Intents.notificationSettings(ctx) },
            checkUpdates = { app.checkUpdates() },
            // Turning it on asks once first: the driver proves the phone can unlock it before it locks anything.
            toggleLock = { if (lockOn) app.setLock(false) else auth?.ask(lockTitle) { app.setLock(true) } },
            openHoursInfo = openHoursInfo,
        ),
    )
}
