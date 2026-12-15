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
import java.time.DateTimeException
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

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
        // A new channel, not "trips" raised: the app cannot raise the importance of a channel that already exists.
        nm?.createNotificationChannel(
            NotificationChannel(CHANNEL_NEW_TRIPS, ctx.getString(R.string.notif_channel_new_trips), NotificationManager.IMPORTANCE_HIGH),
        )
        nm?.createNotificationChannel(
            NotificationChannel(CHANNEL_TRIPS, ctx.getString(R.string.notif_channel_trips), NotificationManager.IMPORTANCE_DEFAULT),
        )
    }

    private fun localized(): Context = localized(app)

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
                    val day = when (n.day) {
                        TripDay.TODAY -> ctx.getString(R.string.notif_today)
                        TripDay.TOMORROW -> ctx.getString(R.string.notif_tomorrow)
                        TripDay.OTHER -> dateText(n.date, ctx.resources.configuration.locales[0])
                    }
                    val public = NotificationCompat.Builder(app, CHANNEL_NEW_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_new, day))
                        .build()
                    NotificationCompat.Builder(app, CHANNEL_NEW_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_new, day))
                        .setContentText(listOfNotNull(n.label, ctx.resources.getQuantityString(R.plurals.notif_stops, n.stops, n.stops)).joinToString(", "))
                        .setCategory(NotificationCompat.CATEGORY_EVENT)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                        .setPublicVersion(public)
                        .setAutoCancel(true)
                        .setContentIntent(open(OPEN_TODAY, ID_TRIPS))
                        .build() to (ID_TRIPS + n.id.hashCode())
                }
                is Notice.TripChanged -> {
                    val day = ctx.getString(if (n.today) R.string.notif_today else R.string.notif_tomorrow)
                    val public = NotificationCompat.Builder(app, CHANNEL_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_changed, day))
                        .build()
                    NotificationCompat.Builder(app, CHANNEL_TRIPS)
                        .setSmallIcon(R.drawable.ic_stat_route)
                        .setContentTitle(ctx.getString(R.string.notif_trip_changed, day))
                        .setContentText(n.label.orEmpty())
                        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                        .setPublicVersion(public)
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
        /** Only the two screens a notification opens; any other extra is ignored. */
        fun knownTarget(target: String?): String? = target?.takeIf { it == OPEN_CHAT || it == OPEN_TODAY || it == OPEN_END_TRIP }

        /** Background work runs with the system locale; the driver picked one of our five in the app. */
        fun localized(app: Context): Context {
            val locales = AppCompatDelegate.getApplicationLocales()
            if (locales.isEmpty) return app
            val config = Configuration(app.resources.configuration).apply { setLocale(locales[0]) }
            return app.createConfigurationContext(config)
        }

        /** Notifications may be posted: always below Android 13, with the runtime permission from 13 on. */
        fun granted(context: Context): Boolean =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        /**
         * "venerdì 12 dicembre" in the language the text resolves to — one of our five, else Italian (the default
         * resources), never a mix. A date the phone cannot read is shown as it came.
         */
        fun dateText(date: String, system: Locale): String {
            val locale = if (system.language in LANGUAGES) system else Locale.ITALIAN
            return try {
                LocalDate.parse(date).format(DateTimeFormatter.ofPattern("EEEE d MMMM", locale))
            } catch (_: DateTimeException) {
                date
            }
        }

        private val LANGUAGES = setOf("it", "bg", "en", "ro", "es")

        const val CHANNEL_MESSAGES = "messages"
        const val CHANNEL_TRIPS = "trips"
        const val CHANNEL_NEW_TRIPS = "trips_new"
        const val EXTRA_OPEN = "rotta.open"
        const val OPEN_CHAT = "chat"
        const val OPEN_TODAY = "today"

        /** „Fine viaggio“ from the trip notification: the app opens on the confirmation (android/SPEC inv. 15). */
        const val OPEN_END_TRIP = "end_trip"
        private const val ID_MESSAGES = 2001
        private const val ID_TRIPS = 3000
    }
}
