package eu.carbonstealth.rotta.core

import kotlin.math.abs

/**
 * Offset between the phone and the server, from the `Date` header of every answer (android/SPEC inv. 19a). The
 * server judges positions by their time, so a wrong phone clock would silently lose them.
 */
class ServerClock {
    @Volatile var offsetMs: Long = 0L
        private set

    val isWrong: Boolean get() = abs(offsetMs) > WARN_MS

    fun observe(serverDateMs: Long, sentAtMs: Long, receivedAtMs: Long) {
        val roundTrip = receivedAtMs - sentAtMs
        if (roundTrip < 0 || roundTrip > MAX_ROUND_TRIP_MS) return
        offsetMs = serverDateMs - (sentAtMs + roundTrip / 2)
    }

    fun correct(phoneMs: Long): Long = phoneMs + offsetMs

    fun now(): Long = correct(System.currentTimeMillis())

    private companion object {
        const val WARN_MS = 2 * 60_000L
        const val MAX_ROUND_TRIP_MS = 10_000L
    }
}
