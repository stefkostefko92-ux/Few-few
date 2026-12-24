package eu.carbonstealth.rotta.ui

import eu.carbonstealth.rotta.data.TripEntity
import eu.carbonstealth.rotta.ui.home.Tab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** „Commesse“ and the stop detail's „Origine del carico“ (android/SPEC inv. 46–47): pure, no Android. */
class OrdersTest {
    private val today = Samples.day.toString()
    private val all = Samples.stops + Samples.tomorrowStops

    @Test fun `the tabs are Fermate, Commesse, Documenti, Opzioni — in this order, Fermate first`() {
        // „Ore“ (inv. 48) sits between Commesse and Documenti; the bar draws it only when the server turned it on.
        assertEquals(listOf(Tab.STOPS, Tab.COMMESSE, Tab.HOURS, Tab.DOCUMENTS, Tab.OPTIONS), Tab.entries.toList())
        assertEquals("the app opens on Fermate", Tab.STOPS, Tab.START)
    }

    @Test fun `today and the next days in date order, each order once in stop order, hand-added stops counted apart`() {
        val cards = Orders.upcoming(listOf(Samples.tomorrow, Samples.trip), all, today)
        assertEquals(listOf("T1", "T2"), cards.map { it.trip.id })
        val first = cards[0]
        assertEquals(listOf("41/2026", "42/2026"), first.lines.map { it.code })
        assertEquals(2, first.looseStops)
        assertEquals(1 to 7, first.done to first.total)
        val c41 = first.lines[0]
        assertEquals("Valsamoggia" to "Monteveglio", c41.from to c41.to)
        assertEquals("ORD-7781", c41.reference)
        assertEquals("Ceramiche Valsamoggia Spa", c41.customer)
        assertEquals("Piastrelle in gres, 4 bancali", c41.goods)
        assertEquals(1 to 2, c41.done to c41.total)
        val c42 = first.lines[1]
        assertEquals("Savignano sul Rubicone" to "Rimini", c42.from to c42.to)
        assertEquals(0 to 3, c42.done to c42.total)
        assertEquals(0, cards[1].looseStops)
    }

    @Test fun `the return to base counts as a stop of the trip, but neither as an order nor as a hand-added stop`() {
        val day = Samples.stops + Samples.homeStop
        val card = Orders.upcoming(listOf(Samples.trip), day, today).single()
        assertEquals(listOf("41/2026", "42/2026"), card.lines.map { it.code })
        assertEquals(2, card.looseStops)
        assertEquals(1 to 8, card.done to card.total)
        assertTrue(Orders.originOf(Samples.homeStop, day).isEmpty())
    }

    @Test fun `past and cancelled trips stay out, but a trip still under way from yesterday stays in`() {
        val yesterday = Samples.day.minusDays(1).toString()
        val trips = listOf(
            TripEntity("old", null, yesterday, "COMPLETED", null, null, null),
            TripEntity("late", null, yesterday, "IN_PROGRESS", null, null, null),
            Samples.trip.copy(status = "CANCELLED"),
            Samples.tomorrow,
        )
        assertEquals(listOf("late", "T2"), Orders.upcoming(trips, all, today).map { it.trip.id })
    }

    @Test fun `a trip without orders shows only its stops`() {
        val loose = Samples.stops.map { it.copy(commessaId = null, commessaNumber = null, commessaYear = null) }
        val card = Orders.upcoming(listOf(Samples.trip), loose, today).single()
        assertTrue(card.lines.isEmpty())
        assertEquals(7, card.looseStops)
    }

    @Test fun `the load comes from the pickups of the same order, and a stop without an order from the loose pickups before it`() {
        val byId = Samples.stops.associateBy { it.id }
        assertEquals(listOf("S1"), Orders.originOf(byId.getValue("S2"), Samples.stops).map { it.id })
        assertEquals(listOf("S5"), Orders.originOf(byId.getValue("S7"), Samples.stops).map { it.id })
        assertTrue("no loose pickup before it: the app does not guess", Orders.originOf(byId.getValue("S3"), Samples.stops).isEmpty())
        assertTrue("a pickup has no origin", Orders.originOf(byId.getValue("S1"), Samples.stops).isEmpty())
        val loose = Samples.stops.map { it.copy(commessaId = null) }
        assertEquals(listOf("S1"), Orders.originOf(loose.first { it.id == "S4" }, loose).map { it.id })
        assertEquals(listOf("S1", "S5"), Orders.originOf(loose.first { it.id == "S7" }, loose).map { it.id })
    }

    @Test fun `the order of the input does not matter`() {
        val shuffled = all.reversed()
        val cards = Orders.upcoming(listOf(Samples.tomorrow, Samples.trip), shuffled, today)
        assertEquals(Orders.upcoming(listOf(Samples.trip, Samples.tomorrow), all, today), cards)
        val sameDay = listOf(Samples.tomorrow.copy(id = "T9", date = today), Samples.trip)
        assertEquals("same date: by id", listOf("T1", "T9"), Orders.upcoming(sameDay, all, today).map { it.trip.id })
        val byId = shuffled.associateBy { it.id }
        assertEquals(listOf("S1"), Orders.originOf(byId.getValue("S2"), shuffled).map { it.id })
    }

    @Test fun `a stop closed on the phone and still queued counts as done`() {
        val closed = Samples.stops.map {
            when (it.id) {
                "S2" -> it.copy(pendingClose = "STOP_COMPLETE")
                "S3" -> it.copy(pendingClose = "STOP_FAIL")
                else -> it
            }
        }
        val card = Orders.upcoming(listOf(Samples.trip), closed, today).single()
        assertEquals(3, card.done)
        assertEquals(2 to 2, card.lines[0].done to card.lines[0].total)
    }

    @Test fun `a place without a city is named by the stop, and an order with deliveries only has no start`() {
        val noCity = Samples.stops.map { if (it.id == "S1") it.copy(city = " ") else it }
        val c41 = Orders.upcoming(listOf(Samples.trip), noCity, today).single().lines[0]
        assertEquals(Samples.stops[0].name, c41.from)
        val deliveriesOnly = Samples.stops.filter { it.id != "S1" }
        val line = Orders.upcoming(listOf(Samples.trip), deliveriesOnly, today).single().lines[0]
        assertEquals(null, line.from)
    }

    @Test fun `a delivery of an order with no pickup of its own has no origin even with loose pickups before it`() {
        val stops = Samples.stops.map { if (it.id == "S1") it.copy(commessaId = null) else it }
        assertTrue(Orders.originOf(stops.first { it.id == "S2" }, stops).isEmpty())
    }
}
