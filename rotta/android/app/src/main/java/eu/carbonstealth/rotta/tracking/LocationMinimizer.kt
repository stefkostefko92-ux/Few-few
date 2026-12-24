package eu.carbonstealth.rotta.tracking

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/** Data minimisation on the phone (android/SPEC inv. 16): the same rounding as the server, at the profile pace. */
object LocationMinimizer {
    const val MIN_SAMPLING_S = 120
    const val MAX_SAMPLING_S = 900
    private const val MAX_ACCURACY_M = 100_000

    data class Sample(val recordedAt: Long, val lat: Double, val lng: Double, val accuracyM: Int?)

    fun minimize(recordedAt: Long, lat: Double, lng: Double, accuracyM: Float?): Sample =
        Sample(recordedAt, round4(lat), round4(lng), accuracyM?.let(::roundAccuracy))

    fun dueAfter(lastKeptAt: Long?, at: Long, samplingSeconds: Int): Boolean =
        lastKeptAt == null || at - lastKeptAt >= samplingSeconds * 1000L

    fun clampSampling(seconds: Int): Int = seconds.coerceIn(MIN_SAMPLING_S, MAX_SAMPLING_S)

    private fun round4(v: Double): Double = Math.round(v * 10_000.0) / 10_000.0

    private fun roundAccuracy(m: Float): Int {
        if (!m.isFinite() || m < 0f) return MAX_ACCURACY_M
        val tens = (m / 10f).toDouble().roundToLong() * 10L
        return min(max(10L, tens), MAX_ACCURACY_M.toLong()).toInt()
    }
}
