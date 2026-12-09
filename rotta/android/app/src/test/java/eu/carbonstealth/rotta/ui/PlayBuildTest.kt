package eu.carbonstealth.rotta.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import eu.carbonstealth.rotta.ui.home.OptionsActions
import eu.carbonstealth.rotta.ui.home.OptionsContent
import eu.carbonstealth.rotta.ui.home.OptionsUi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * android/SPEC inv. 41: the Google Play build updates only through Play. „Opzioni“ has no manual check, and the
 * Play manifest drops the install permission and the install receiver (src/play/AndroidManifest.xml).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class PlayBuildTest {
    @get:Rule val compose = createComposeRule()

    private val noop: () -> Unit = {}

    private fun show(selfUpdate: Boolean) = compose.setContent {
        OptionsContent(
            OptionsUi(null, null, "Trasporti Esempio Srl", versionName = "0.2.8", selfUpdate = selfUpdate),
            OptionsActions({}, {}, {}, noop, noop),
        )
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun `the Play build says Play updates the app and shows no manual check`() {
        show(selfUpdate = false)
        compose.onNodeWithText("Gli aggiornamenti arrivano da Google Play.").performScrollTo().assertIsDisplayed()
        assertEquals(0, count("Verifica aggiornamenti"))
    }

    @Test fun `the APK from our server keeps the manual check`() {
        show(selfUpdate = true)
        compose.onNodeWithText("Verifica aggiornamenti").performScrollTo().assertIsDisplayed()
        assertEquals(0, count("Gli aggiornamenti arrivano da Google Play."))
    }

    @Test fun `the Play manifest removes exactly what the main manifest declares for self-update`() {
        val main = File("src/main/AndroidManifest.xml").readText()
        val play = File("src/play/AndroidManifest.xml").readText()
        for (name in listOf("android.permission.REQUEST_INSTALL_PACKAGES", ".update.InstallResultReceiver")) {
            assertTrue("main declares $name", main.contains("android:name=\"$name\""))
            val removed = Regex("""android:name="${Regex.escape(name)}"\s+tools:node="remove"""")
            assertTrue("play removes $name", removed.containsMatchIn(play))
        }
    }
}
