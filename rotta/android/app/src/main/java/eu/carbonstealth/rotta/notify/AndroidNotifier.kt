package eu.carbonstealth.rotta.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import eu.carbonstealth.rotta.MainActivity
import eu.carbonstealth.rotta.R

/**
 * System notifications in the driver's app language (android/SPEC inv. 34). On the lock screen only
 * "New message" shows — the text is in the private version.
 */
class AndroidNotifier(private val app: Context) : Notifier {
    init {
        val nm = app.getSystemService(NotificationManager::class.java)
        val ctx = localized()
        nm?.createNotificationChannel(
            NotificationChannel(CHANNEL_MESSAGES, ctx.getString(R.string.notif_channel_messages), NotificationManager.IMPORTANCE_HIGH),
        )
        nm?.createNotificationChannel(
            NotificationChannel(CHANNEL_TRIPS, ctx.getString(R.string.notif_channel_trips), NotificationManager.IMPORTANCE_DEFAULT),
        )
    }

    /** Background work runs with the system locale; the driver picked one of our five in the app. */
    private fun localized(): Context {
        val locales = AppCompatDelegate.getApplicationLocales()
        if (locales.isEmpty) return app
        val config = Configuration(app.resources.configuration).apply { setLocale(locales[0]) }
        return app.createConfigurationContext(config)
    }

    private fun allowed(): Boolean = granted(app)

    private fun open(target: String, code: Int): PendingIntent = PendingIntent.getActivity(
        app,
        code,
        Intent(app, MainActivity::class.java)
            .putExtra(EXTRA_OPEN, target)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    override fun post(notices: List<Notice>) {
        if (notices.isEmpty() || !allowed()) return
        val ctx = localized()
        val nm = NotificationManagerCompat.from(app)
        for (n in notices) {
            val built = when (n) {
                is Notice.Messages -> {
                    val title = if (n.count == 1) {
                        ctx.getString(R.string.notif_message_title)
                    } else {
                        ctx.resources.getQuantityString(R.plurals.notif_messages, n.count, n.count)
                    }
                    val public = NotificationCompat.Builder(app, CHANNEL_MESSAGES)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_message_public))
                        .build()
                    NotificationCompat.Builder(app, CHANNEL_MESSAGES)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(title)
                        .setContentText(n.latest)
                        .setStyle(NotificationCompat.BigTextStyle().bigText(n.latest))
                        .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                        .setPublicVersion(public)
                        .setAutoCancel(true)
                        .setContentIntent(open(OPEN_CHAT, ID_MESSAGES))
                        .build() to ID_MESSAGES
                }
                is Notice.TripNew -> {
                    val day = ctx.getString(if (n.today) R.string.notif_today else R.string.notif_tomorrow)
                    NotificationCompat.Builder(app, CHANNEL_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_new, day))
                        .setContentText(listOfNotNull(n.label, ctx.resources.getQuantityString(R.plurals.notif_stops, n.stops, n.stops)).joinToString(", "))
                        .setAutoCancel(true)
                        .setContentIntent(open(OPEN_TODAY, ID_TRIPS))
                        .build() to (ID_TRIPS + n.id.hashCode())
                }
                is Notice.TripChanged -> {
                    val day = ctx.getString(if (n.today) R.string.notif_today else R.string.notif_tomorrow)
                    NotificationCompat.Builder(app, CHANNEL_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_changed, day))
                        .setContentText(n.label.orEmpty())
                        .setAutoCancel(true)
                        .setContentIntent(open(OPEN_TODAY, ID_TRIPS))
                        .build() to (ID_TRIPS + n.id.hashCode())
                }
            }
            try {
                nm.notify(built.second, built.first)
            } catch (_: SecurityException) {
                // The permission was revoked between the check and the post: the screen shows it anyway.
            }
        }
    }

    companion object {
        /** Notifications may be posted: always below Android 13, with the runtime permission from 13 on. */
        fun granted(context: Context): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        const val CHANNEL_MESSAGES = "messages"
        const val CHANNEL_TRIPS = "trips"
        const val EXTRA_OPEN = "rotta.open"
        const val OPEN_CHAT = "chat"
        const val OPEN_TODAY = "today"
        private const val ID_MESSAGES = 2001
        private const val ID_TRIPS = 3000
    }
}
