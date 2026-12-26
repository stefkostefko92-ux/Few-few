package eu.carbonstealth.rotta.ui

import androidx.compose.runtime.Immutable
import eu.carbonstealth.rotta.data.RETURN_KIND
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.data.TripEntity

/** One order of a trip as the driver sees it in „Commesse“ (android/SPEC inv. 46). */
@Immutable
data class CommessaLine(
    /** „42/2026“. */
    val code: String,
    val reference: String?,
    /** „Per conto di“: only the customer's name (server inv. 86). */
    val customer: String?,
    /** Where it loads and unloads: the city of the first pickup and of the last delivery, else the place's name. */
    val from: String?,
    val to: String?,
    val goods: String?,
    val done: Int,
    val total: Int,
)

/** A trip of today or of the next days, with its orders in stop order. */
@Immutable
data class TripCard(
    val trip: TripEntity,
    val lines: List<CommessaLine>,
    /** Stops the office added by hand, without an order. */
    val looseStops: Int,
    val done: Int,
    val total: Int,
)

object Orders {
    /**
     * Today's and the next days' trips in date order, plus a trip still under way from an earlier day. A cancelled
     * trip is left out: there is nothing to do on it.
     */
    fun upcoming(trips: List<TripEntity>, stops: List<StopView>, today: String): List<TripCard> {
        val byTrip = stops.groupBy { it.tripId }
        return trips
            .filter { it.status != "CANCELLED" && (it.date >= today || it.status == "IN_PROGRESS") }
            .sortedWith(compareBy({ it.date }, { it.id }))
            .map { t ->
                val own = byTrip[t.id].orEmpty().sortedBy { it.seq }
                TripCard(
                    trip = t,
                    lines = own.filter { it.commessaId != null }.groupBy { it.commessaId }.values.map(::lineOf),
                    // The return to base (server inv. 89) is a stop of the trip, not one the office added by hand.
                    looseStops = own.count { it.commessaId == null && it.kind != RETURN_KIND },
                    done = own.count(::closed),
                    total = own.size,
                )
            }
    }

    /**
     * Where the load of a delivery comes from: the pickups of the same order; for a stop without an order, the
     * pickups without an order before it. Nothing for a pickup, and nothing when no pickup fits — the app does not
     * guess a link the office did not make.
     */
    fun originOf(stop: StopView, stops: List<StopView>): List<StopView> {
        if (stop.kind != "DELIVERY") return emptyList()
        val pickups = stops.filter { it.kind == "PICKUP" && it.id != stop.id }.sortedBy { it.seq }
        val order = stop.commessaId
        return if (order != null) {
            pickups.filter { it.commessaId == order }
        } else {
            pickups.filter { it.commessaId == null && it.seq < stop.seq }
        }
    }

    private fun lineOf(stops: List<StopView>): CommessaLine {
        val first = stops.first()
        return CommessaLine(
            code = first.commessaCode ?: "",
            reference = first.commessaRef,
            customer = first.commessaCustomer,
            from = stops.firstOrNull { it.kind == "PICKUP" }?.let(::place),
            to = stops.lastOrNull { it.kind == "DELIVERY" }?.let(::place),
            goods = stops.firstNotNullOfOrNull { it.goodsDescription },
            done = stops.count(::closed),
            total = stops.size,
        )
    }

    private fun place(stop: StopView): String = stop.city?.takeIf { it.isNotBlank() } ?: stop.name

    private fun closed(stop: StopView): Boolean = stop.effectiveStatus != "PENDING"
}
