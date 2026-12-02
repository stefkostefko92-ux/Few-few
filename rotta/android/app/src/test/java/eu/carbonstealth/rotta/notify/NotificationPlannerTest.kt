package eu.carbonstealth.rotta.notify

import org.junit.Assert.assertEquals
import org.junit.Test

/** What becomes a notification (android/SPEC inv. 34). */
class NotificationPlannerTest {
    private val today = "2026-12-02"
    private val tomorrow = "2026-12-03"
    private fun trip(id: String, date: String = today, version: Int = 0, status: String = "PLANNED") =
        TripSnapshot(id, date, version, 5, "FX391EY", status)

    @Test fun `new office messages become one notice with the latest text`() {
        val n = NotificationPlanner.plan(emptyMap(), emptyList(), listOf("Primo", "Secondo"), today, tomorrow, firstSnapshot = false)
        assertEquals(listOf(Notice.Messages(2, "Secondo")), n)
    }

    @Test fun `a new trip today or tomorrow is news, other days are not`() {
        val n = NotificationPlanner.plan(
            mapOf("A" to 0),
            listOf(trip("A"), trip("B", tomorrow), trip("C", "2026-12-09")),
            emptyList(),
            today,
            tomorrow,
            firstSnapshot = false,
        )
        assertEquals(listOf(Notice.TripNew("B", today = false, stops = 5, label = "FX391EY")), n)
    }

    @Test fun `a higher version is a change and the same version is not told twice`() {
        val changed = NotificationPlanner.plan(mapOf("A" to 1), listOf(trip("A", version = 2)), emptyList(), today, tomorrow, firstSnapshot = false)
        assertEquals(listOf(Notice.TripChanged("A", today = true, label = "FX391EY")), changed)
        val same = NotificationPlanner.plan(mapOf("A" to 2), listOf(trip("A", version = 2)), emptyList(), today, tomorrow, firstSnapshot = false)
        assertEquals(emptyList<Notice>(), same)
    }

    @Test fun `the trip the driver finished is not news to the driver`() {
        // The last stop sent offline closes the trip on the server (version + 1) while the app is in the background.
        val n = NotificationPlanner.plan(mapOf("A" to 3), listOf(trip("A", version = 4, status = "COMPLETED")), emptyList(), today, tomorrow, firstSnapshot = false)
        assertEquals(emptyList<Notice>(), n)
    }

    @Test fun `Oggi offers notifications only on Android 13+, without the permission, until answered`() {
        assertEquals(true, NotificationAsk.shouldOffer(sdk = 33, granted = false, asked = false))
        assertEquals(false, NotificationAsk.shouldOffer(sdk = 32, granted = false, asked = false))
        assertEquals(false, NotificationAsk.shouldOffer(sdk = 34, granted = true, asked = false))
        assertEquals(false, NotificationAsk.shouldOffer(sdk = 34, granted = false, asked = true))
    }

    @Test fun `the first snapshot after sign-in is not news, messages still are`() {
        val n = NotificationPlanner.plan(emptyMap(), listOf(trip("A")), listOf("Benvenuto"), today, tomorrow, firstSnapshot = true)
        assertEquals(listOf(Notice.Messages(1, "Benvenuto")), n)
    }
}
