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
        // The Date header is cut to the second, so the true server time lies in [date, date + 1 s): take the middle.
        // Without it corrected times run ~0.5 s early and a fix right after „Inizia viaggio“ lands before the session
        // start on the server (OUT_OF_WINDOW) — found by LiveServerTest against the real server.
        offsetMs = serverDateMs + HEADER_RESOLUTION_MS / 2 - (sentAtMs + roundTrip / 2)
    }

    fun correct(phoneMs: Long): Long = phoneMs + offsetMs

    fun now(): Long = correct(System.currentTimeMillis())

    private companion object {
        const val WARN_MS = 2 * 60_000L
        const val MAX_ROUND_TRIP_MS = 10_000L
        const val HEADER_RESOLUTION_MS = 1_000L
    }
}
