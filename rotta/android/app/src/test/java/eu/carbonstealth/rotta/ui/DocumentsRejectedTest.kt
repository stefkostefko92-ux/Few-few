package eu.carbonstealth.rotta.ui

import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import eu.carbonstealth.rotta.data.ProofEntity
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.home.DocumentsContent
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** A photo the office will never receive says why and what to do, instead of a bare red word (inv. 23). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class DocumentsRejectedTest {
    @get:Rule val compose = createComposeRule()

    private fun proof(state: String) = ProofEntity("P9", "S1", "PHOTO", "p9.jpg", "image/jpeg", 1_765_000_000_000, state)

    @Test fun `a rejected photo explains itself and leads to the office chat`() {
        var chats = 0
        compose.setContent {
            MapScreen(emptyList(), seed = 1) { DocumentsContent(listOf(proof(ProofEntity.REJECTED)), mapOf("S1" to "Magazzini Reno"), openChat = { chats++ }) }
        }
        compose.onNodeWithText("Non è arrivata in ufficio", substring = true).assertExists()
        compose.onNodeWithText("Scrivi all'ufficio").performClick()
        assertEquals(1, chats)
    }

    @Test fun `a sent photo carries no warning`() {
        compose.setContent {
            MapScreen(emptyList(), seed = 1) { DocumentsContent(listOf(proof(ProofEntity.SENT)), mapOf("S1" to "Magazzini Reno"), openChat = {}) }
        }
        compose.onNodeWithText("Non è arrivata in ufficio", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Scrivi all'ufficio").assertDoesNotExist()
    }
}
