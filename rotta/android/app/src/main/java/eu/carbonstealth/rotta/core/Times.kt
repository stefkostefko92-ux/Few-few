package eu.carbonstealth.rotta.core

import java.time.Instant
import java.time.format.DateTimeParseException

/** ISO-8601 instants as the server writes them (`2026-12-02T07:00:00.000Z`). */
object Times {
    fun parse(iso: String?): Long? = try {
        iso?.let { Instant.parse(it).toEpochMilli() }
    } catch (_: DateTimeParseException) {
        null
    }

    fun format(ms: Long): String = Instant.ofEpochMilli(ms).toString()

    /** The `yyyy-MM-dd` of a Prisma `@db.Date` value. */
    fun day(iso: String): String = iso.take(10)
}
