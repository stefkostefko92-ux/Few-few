package eu.carbonstealth.rotta.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.net.toUri
import eu.carbonstealth.rotta.data.StopView

/** Hands-off to the phone's own apps: the navigator, the dialler, the settings. */
object Intents {
    fun navigate(context: Context, stop: StopView): Boolean {
        val uri = if (stop.lat != null && stop.lng != null) {
            "geo:${stop.lat},${stop.lng}?q=${stop.lat},${stop.lng}(${Uri.encode(stop.name)})".toUri()
        } else {
            ("geo:0,0?q=" + Uri.encode(UiFormat.address(stop))).toUri()
        }
        return launch(context, Intent(Intent.ACTION_VIEW, uri))
    }

    /** ACTION_DIAL needs no permission: the driver presses call in the dialler. */
    fun dial(context: Context, phone: String): Boolean = launch(context, Intent(Intent.ACTION_DIAL, ("tel:" + Uri.encode(phone)).toUri()))

    fun appSettings(context: Context): Boolean =
        launch(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))

    /** The phone's page for this app's notifications (API 26+). */
    fun notificationSettings(context: Context): Boolean =
        launch(context, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))

    private fun launch(context: Context, intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }
}
