package eu.carbonstealth.rotta.tracking

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import eu.carbonstealth.rotta.notify.AndroidNotifier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** „Fine viaggio“ in the notification only opens the app to confirm; pause and resume act at once (inv. 15). */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class, sdk = [36])
class TripNotificationTest {
    private val app: Application = ApplicationProvider.getApplicationContext()

    @Test fun `the end action opens the app on the confirmation, it never ends the run by itself`() {
        val n = TripNotification.build(app, paused = false, stale = false, samplingMinutes = 2)
        val end = n.actions[1].actionIntent
        assertTrue(end.isActivity)
        assertEquals(AndroidNotifier.OPEN_END_TRIP, shadowOf(end).savedIntent.getStringExtra(AndroidNotifier.EXTRA_OPEN))
    }

    @Test fun `pause still goes straight to the running service`() {
        val n = TripNotification.build(app, paused = false, stale = false, samplingMinutes = 2)
        val pause = n.actions[0].actionIntent
        assertTrue(pause.isService)
        assertEquals(TrackingService.ACTION_PAUSE, shadowOf(pause).savedIntent.action)
    }
}
