package eu.carbonstealth.rotta.tracking

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import eu.carbonstealth.rotta.MainActivity
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.notify.AndroidNotifier

/** The always-visible notice of a running trip, with „Pausa“/„Riprendi“ and „Fine viaggio“ (inv. 13, 15). */
object TripNotification {
    const val CHANNEL = "trip"
    const val ID = 4390

    fun createChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL, context.getString(R.string.notif_channel), NotificationManager.IMPORTANCE_LOW)
        channel.description = context.getString(R.string.notif_channel_desc)
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
    }

    fun build(context: Context, paused: Boolean, stale: Boolean, samplingMinutes: Int): Notification {
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val title = context.getString(if (paused) R.string.notif_paused_title else R.string.notif_running_title)
        val text = when {
            paused -> context.getString(R.string.notif_paused_text)
            stale -> context.getString(R.string.notif_stale_text)
            else -> context.resources.getQuantityString(R.plurals.notif_running_text, samplingMinutes, samplingMinutes)
        }
        val toggle = if (paused) TrackingService.ACTION_RESUME else TrackingService.ACTION_PAUSE
        return NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_route)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(open)
            .addAction(0, context.getString(if (paused) R.string.action_resume else R.string.action_pause), action(context, toggle, 1))
            .addAction(0, context.getString(R.string.action_end_trip), confirmEnd(context))
            .build()
    }

    /**
     * Ending is not undone from the phone, so a tap in the shade never ends the run by itself: it opens the app on
     * the same confirmation as the button on screen.
     */
    private fun confirmEnd(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        2,
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(AndroidNotifier.EXTRA_OPEN, AndroidNotifier.OPEN_END_TRIP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Commands go to the service that is already running; they never start a new one (inv. 15). */
    private fun action(context: Context, action: String, code: Int): PendingIntent = PendingIntent.getService(
        context,
        code,
        Intent(context, TrackingService::class.java).setAction(action),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
