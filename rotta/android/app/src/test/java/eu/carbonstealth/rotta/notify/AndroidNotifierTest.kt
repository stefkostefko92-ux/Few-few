package eu.carbonstealth.rotta.notify

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** What shows on the lock screen, and which extras open the app (android/SPEC inv. 34). */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class AndroidNotifierTest {
    private val app: Application = ApplicationProvider.getApplicationContext()

    private fun posted(vararg notices: Notice): List<Notification> {
        shadowOf(app).grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
        AndroidNotifier(app).post(notices.toList())
        val nm = app.getSystemService(NotificationManager::class.java)
        return shadowOf(nm).allNotifications
    }

    private fun assertPrivate(n: Notification, label: String) {
        assertEquals(Notification.VISIBILITY_PRIVATE, n.visibility)
        val public = n.publicVersion
        assertNotNull(public)
        val text = listOfNotNull(
            public.extras.getCharSequence(Notification.EXTRA_TITLE), public.extras.getCharSequence(Notification.EXTRA_TEXT),
        ).joinToString(" ")
        assertEquals(false, text.contains(label))
    }

    @Test fun `a new trip is private and its public version has no label`() {
        val n = posted(Notice.TripNew("T1", "2026-12-05", TripDay.TODAY, 4, "Magazzino Bologna")).single()
        assertPrivate(n, "Magazzino Bologna")
        assert(n.extras.getCharSequence(Notification.EXTRA_TEXT).toString().startsWith("Magazzino Bologna"))
    }

    @Test fun `a changed trip is private and its public version has no label`() {
        val n = posted(Notice.TripChanged("T1", true, "Magazzino Bologna")).single()
        assertPrivate(n, "Magazzino Bologna")
        assertEquals("Magazzino Bologna", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
    }

    @Test fun `only the chat and the day open from a notification`() {
        assertEquals("chat", AndroidNotifier.knownTarget("chat"))
        assertEquals("today", AndroidNotifier.knownTarget("today"))
        assertEquals("end_trip", AndroidNotifier.knownTarget("end_trip"))
        assertNull(AndroidNotifier.knownTarget("settings"))
        assertNull(AndroidNotifier.knownTarget("../chat"))
        assertNull(AndroidNotifier.knownTarget(""))
        assertNull(AndroidNotifier.knownTarget(null))
    }
}
