package eu.carbonstealth.rotta.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.routes.GlassDialog
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * An open glass dialog is modal for TalkBack (android/SPEC inv. 26): the screen under it cannot be reached, and the
 * scrim and the card are not empty buttons.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class DialogModalTest {
    @get:Rule val compose = createComposeRule()

    private var open by mutableStateOf(true)
    private var dismissed = 0

    private fun show() = compose.setContent {
        MapScreen(emptyList(), seed = 1) {
            Column {
                Text("Fermata sotto")
                GlassButton("Naviga sotto", null, {}, Modifier.fillMaxWidth())
            }
            if (open) {
                GlassDialog("Segnala ritardo", onDismiss = { dismissed++ }) {
                    Text("Dentro il dialogo")
                    GlassButton("Annulla", null, { open = false }, Modifier.fillMaxWidth())
                }
            }
        }
    }

    /** What TalkBack sees: the merged tree, where cleared semantics are gone. */
    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun `with the dialog open only the dialog can be reached`() {
        show()
        compose.onNodeWithText("Segnala ritardo").assertExists()
        compose.onNodeWithText("Dentro il dialogo").assertExists()
        assertEquals(0, count("Fermata sotto"))
        assertEquals(0, count("Naviga sotto"))
    }

    @Test fun `only the dialog's own buttons can be activated, not the scrim or the card`() {
        show()
        val clickable = compose.onAllNodes(hasClickAction()).fetchSemanticsNodes()
        assertEquals(1, clickable.size)
        compose.onNodeWithText("Annulla").assertExists()
    }

    @Test fun `once the dialog closes the screen under it is reachable again`() {
        show()
        compose.onNodeWithText("Annulla").performClick()
        compose.waitForIdle()
        assertEquals(1, count("Fermata sotto"))
        assertEquals(1, count("Naviga sotto"))
        assertEquals(0, count("Dentro il dialogo"))
        assertEquals(0, dismissed)
    }
}
