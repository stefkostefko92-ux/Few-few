package eu.carbonstealth.rotta.push

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import com.google.firebase.FirebaseApp
import eu.carbonstealth.rotta.net.PushConfigDto
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Firebase starts only with the server's details, never by itself (android/SPEC inv. 35). */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class FirebaseRuntimeTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val details = PushConfigDto(
        appId = "1:123456789012:android:0123456789abcdef",
        apiKey = "AIzaSyFakeFakeFakeFakeFakeFakeFakeFake12",
        projectId = "rotta-test",
        senderId = "123456789012",
    )

    @After fun close() {
        FirebaseApp.getApps(context).forEach { it.delete() }
    }

    @Test fun `without the server's details Firebase never starts — not even on register or sign-out`() {
        val channel = FcmChannel(context) { null }
        assertNull(channel.ensure())
        channel.register()
        channel.forget()
        assertTrue(FirebaseApp.getApps(context).isEmpty())
    }

    @Test fun `with them it starts once, with exactly those details`() {
        var asked = 0
        val channel = FcmChannel(context) { asked++; details }
        val app = channel.ensure()
        assertEquals("rotta-test", app?.options?.projectId)
        assertEquals(details.appId, app?.options?.applicationId)
        assertEquals(details.senderId, app?.options?.gcmSenderId)
        // A second call reuses the started Firebase: a new project takes effect after a restart.
        val other = FcmChannel(context) { details.copy(projectId = "other-project") }
        assertEquals("rotta-test", other.ensure()?.options?.projectId)
        assertEquals(1, asked)
    }
}
