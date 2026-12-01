package eu.carbonstealth.rotta.ui

import android.content.res.Resources
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.Money
import eu.carbonstealth.rotta.data.StopView
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Display formats in the app language and the phone's time zone. */
object UiFormat {
    private val hm = DateTimeFormatter.ofPattern("H:mm")

    fun time(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String = hm.format(Instant.ofEpochMilli(ms).atZone(zone))

    fun date(ms: Long, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String =
        DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(Instant.ofEpochMilli(ms).atZone(zone))

    fun dayTitle(ms: Long, locale: Locale, zone: ZoneId = ZoneId.systemDefault()): String =
        DateTimeFormatter.ofPattern("EEEE d MMMM", locale).format(Instant.ofEpochMilli(ms).atZone(zone))
            .replaceFirstChar { it.titlecase(locale) }

    fun euro(cents: Long, locale: Locale): String = "€ " + Money.formatAmount(cents, locale)

    fun duration(res: Resources, ms: Long): String {
        val minutes = (ms / 60_000).coerceAtLeast(0)
        return if (minutes >= 60) {
            res.getString(R.string.duration_hm, minutes / 60, minutes % 60)
        } else {
            res.getString(R.string.duration_m, minutes)
        }
    }

    /** „entro le 8:00“, „8:00–12:00“, „dalle 14:00“ or „in giornata“. */
    fun window(res: Resources, stop: StopView): String {
        val from = stop.windowFrom
        val to = stop.windowTo
        return when {
            stop.requiredAt != null -> res.getString(R.string.window_by, time(stop.requiredAt))
            from != null && to != null -> res.getString(R.string.window_between, time(from), time(to))
            to != null -> res.getString(R.string.window_by, time(to))
            from != null -> res.getString(R.string.window_from, time(from))
            else -> res.getString(R.string.window_any)
        }
    }

    fun address(stop: StopView): String = buildString {
        append(stop.address)
        val place = listOfNotNull(stop.postalCode, stop.city).joinToString(" ")
        if (place.isNotBlank()) append(", ").append(place)
        if (!stop.province.isNullOrBlank()) append(" (").append(stop.province).append(')')
    }
}
