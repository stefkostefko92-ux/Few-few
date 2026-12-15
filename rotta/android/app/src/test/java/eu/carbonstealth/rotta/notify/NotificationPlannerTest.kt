package eu.carbonstealth.rotta.notify

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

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

    @Test fun `every new open trip is news, whatever its date`() {
        val n = NotificationPlanner.plan(
            mapOf("A" to 0),
            listOf(trip("A"), trip("B", tomorrow), trip("C", "2026-12-09"), trip("D", "2026-12-01", status = "IN_PROGRESS")),
            emptyList(),
            today,
            tomorrow,
            firstSnapshot = false,
        )
        assertEquals(
            listOf(
                Notice.TripNew("B", tomorrow, TripDay.TOMORROW, stops = 5, label = "FX391EY"),
                Notice.TripNew("C", "2026-12-09", TripDay.OTHER, stops = 5, label = "FX391EY"),
                Notice.TripNew("D", "2026-12-01", TripDay.OTHER, stops = 5, label = "FX391EY"),
            ),
            n,
        )
    }

    @Test fun `a new trip already closed or cancelled is not work to do`() {
        val n = NotificationPlanner.plan(
            emptyMap(),
            listOf(trip("A", status = "COMPLETED"), trip("B", status = "CANCELLED"), trip("C")),
            emptyList(),
            today,
            tomorrow,
            firstSnapshot = false,
        )
        assertEquals(listOf(Notice.TripNew("C", today, TripDay.TODAY, stops = 5, label = "FX391EY")), n)
    }

    @Test fun `a change is told only for today and tomorrow`() {
        val n = NotificationPlanner.plan(mapOf("A" to 0), listOf(trip("A", "2026-12-09", version = 1)), emptyList(), today, tomorrow, firstSnapshot = false)
        assertEquals(emptyList<Notice>(), n)
    }

    @Test fun `on screen only a new trip is told, messages and changes show in the app`() {
        val n = NotificationPlanner.plan(
            mapOf("A" to 0),
            listOf(trip("A", version = 1), trip("B", "2026-12-09")),
            listOf("Ciao"),
            today,
            tomorrow,
            firstSnapshot = false,
            foreground = true,
        )
        assertEquals(listOf(Notice.TripNew("B", "2026-12-09", TripDay.OTHER, stops = 5, label = "FX391EY")), n)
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

    @Test fun `a later date reads in the language of the text, unknown languages fall back to Italian`() {
        assertEquals("mercoledì 9 dicembre", AndroidNotifier.dateText("2026-12-09", Locale.ITALIAN))
        assertEquals("сряда 9 декември", AndroidNotifier.dateText("2026-12-09", Locale.forLanguageTag("bg")))
        assertEquals("mercoledì 9 dicembre", AndroidNotifier.dateText("2026-12-09", Locale.GERMAN))
        assertEquals("not-a-date", AndroidNotifier.dateText("not-a-date", Locale.ITALIAN))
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
