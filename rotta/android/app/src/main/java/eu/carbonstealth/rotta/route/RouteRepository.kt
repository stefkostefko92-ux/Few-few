package eu.carbonstealth.rotta.route

import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi

/** Km and time to a stop; [live] = from the phone's position now, else the planned leg from the previous stop. */
data class RouteEstimate(val distanceM: Int, val durationS: Int, val live: Boolean)

/**
 * The live estimate (android/SPEC inv. 39): the position goes to our server in the body of one request and is
 * kept nowhere — here only the answer, for two minutes, per stop.
 */
class RouteRepository(private val api: DriverApi, private val now: () -> Long = System::currentTimeMillis) {
    private data class Cached(val stopId: String, val at: Long, val estimate: RouteEstimate)

    @Volatile private var cached: Cached? = null

    suspend fun live(stopId: String, lat: Double, lng: Double): RouteEstimate? {
        cached?.takeIf { it.stopId == stopId && now() - it.at < TTL_MS }?.let { return it.estimate }
        val r = api.route(stopId, lat, lng) as? ApiResult.Ok ?: return null
        val estimate = RouteEstimate(r.value.distanceM, r.value.durationS, live = true)
        cached = Cached(stopId, now(), estimate)
        return estimate
    }

    companion object {
        const val TTL_MS = 120_000L

        fun planned(legDistanceM: Int?, legDurationS: Int?): RouteEstimate? =
            if (legDistanceM != null && legDurationS != null) RouteEstimate(legDistanceM, legDurationS, live = false) else null
    }
}
