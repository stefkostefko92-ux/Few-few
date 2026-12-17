package eu.carbonstealth.rotta.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.test.onRoot
import eu.carbonstealth.rotta.ui.lock.LockCard
import eu.carbonstealth.rotta.ui.lock.LockContent
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** android/SPEC inv. 51: the lock covers everything, and the option says what it needs before it can be on. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class AppLockScreenTest {
    @get:Rule val compose = createComposeRule()

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun `the cover takes every touch and only its button unlocks`() {
        var under = 0
        var unlock = 0
        compose.setContent {
            Box(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxSize().clickable { under++ }) { Text("Fermate") }
                LockContent { unlock++ }
            }
        }
        compose.onNodeWithText("Rotta è bloccata").assertIsDisplayed()
        compose.onRoot().performTouchInput { click(topLeft) }
        assertEquals("the screen underneath gets no touch", 0, under)
        compose.onNodeWithText("Sblocca").performClick()
        assertEquals(1, unlock)
    }

    @Test fun `off with a screen lock, it can be turned on`() {
        var toggled = 0
        compose.setContent { LockCard(enabled = false, available = true) { toggled++ } }
        compose.onNodeWithText("Attiva il blocco").performClick()
        assertEquals(1, toggled)
    }

    @Test fun `without a screen lock on the phone it cannot be turned on`() {
        compose.setContent { LockCard(enabled = false, available = false) {} }
        compose.onNodeWithText("Per usarlo imposta prima un blocco schermo sul telefono.").assertIsDisplayed()
        assertEquals(0, count("Attiva il blocco"))
    }

    @Test fun `on, it can be turned off`() {
        var toggled = 0
        compose.setContent { LockCard(enabled = true, available = true) { toggled++ } }
        compose.onNodeWithText("Disattiva il blocco").performClick()
        assertEquals(1, toggled)
    }
}
