package eu.carbonstealth.rotta.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.ui.stop.StopActions
import eu.carbonstealth.rotta.ui.stop.StopContent
import eu.carbonstealth.rotta.ui.stop.StopDetailUi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The stop's „Dettaglio“ (android/SPEC inv. 47): „Letta“, the cards shown only with data, and the close bar. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class StopDetailTest {
    @get:Rule val compose = createComposeRule()

    private val noop: () -> Unit = {}
    private val read = Samples.stops[1]

    private fun show(stop: StopView, detail: StopDetailUi = StopDetailUi(readReceipts = true)) = compose.setContent {
        StopContent(stop, stop.seq, Samples.stops.size, emptyList(), StopActions(noop, {}, {}, noop, noop, noop), detail = detail)
    }

    private fun seen(text: String, substring: Boolean = false) =
        compose.onNodeWithText(text, substring = substring).performScrollTo().assertIsDisplayed()

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    @Test fun `the return to base has one button and nothing to hand over`() {
        show(Samples.homeStop)
        seen("Rientro in sede")
        seen("Sede dell'azienda")
        compose.onNodeWithText("Sono arrivato in sede").assertIsDisplayed()
        for (absent in listOf("Problema", "Completa consegna", "Chiama", "Scansiona i colli", "Orari")) {
            assertEquals(absent, 0, count(absent))
        }
    }

    @Test fun `arriving at base asks once before it closes the return`() {
        var arrived = 0
        compose.setContent {
            StopContent(
                Samples.homeStop, Samples.homeStop.seq, Samples.stops.size, emptyList(),
                StopActions(noop, {}, {}, noop, noop, noop, arriveAtBase = { arrived++ }),
            )
        }
        compose.onNodeWithText("Sono arrivato in sede").performClick()
        compose.onNodeWithText("Confermi il rientro in sede?").assertIsDisplayed()
        assertEquals("no tap closes it before the answer", 0, arrived)
        compose.onNodeWithText("Annulla").performClick()
        assertEquals(0, count("Confermi il rientro in sede?"))
        assertEquals(0, arrived)
        compose.onNodeWithText("Sono arrivato in sede").performClick()
        compose.onNodeWithText("Sì, sono in sede").performClick()
        assertEquals(1, arrived)
        assertEquals(0, count("Confermi il rientro in sede?"))
    }

    @Test fun `Letta is shown for an open stop read under a company that turned it on`() {
        show(read)
        seen("Letta")
    }

    @Test fun `Letta is absent when the company has it off`() {
        show(read, StopDetailUi(readReceipts = false))
        assertEquals(0, count("Letta"))
    }

    @Test fun `Letta is absent on a stop the server closed`() {
        show(read.copy(status = "DONE"))
        assertEquals(0, count("Letta"))
    }

    @Test fun `Letta is absent on a stop closed on the phone and still queued`() {
        show(read.copy(pendingClose = "STOP_COMPLETE"))
        assertEquals(0, count("Letta"))
    }

    @Test fun `Letta is absent when this version was not read`() {
        show(read.copy(version = 3, readVersion = 2))
        assertEquals(0, count("Letta"))
    }

    @Test fun `cards without data stay hidden`() {
        show(Samples.stops[2])
        assertEquals(0, count("Caratteristiche"))
        assertEquals(0, count("Per conto di"))
        assertEquals(0, count("Origine del carico"))
    }

    @Test fun `with data the needs come in the server's order, with the metres, the order and the origin`() {
        show(read, StopDetailUi(readReceipts = true, origin = Orders.originOf(read, Samples.stops)))
        seen("Caratteristiche")
        seen("Sponda idraulica")
        seen("Transpallet")
        val lift = compose.onNodeWithText("Sponda idraulica").getBoundsInRoot().top
        val jack = compose.onNodeWithText("Transpallet").getBoundsInRoot().top
        assertTrue("TAIL_LIFT before PALLET_JACK", lift < jack)
        seen("4,8 m di pianale", substring = true)
        seen("Per conto di")
        seen("Ceramiche Valsamoggia Spa")
        seen("Commessa 41/2026", substring = true)
        seen("Origine del carico")
    }

    @Test fun `a delivery is unloaded and closed with Completa consegna`() {
        show(read)
        seen("Luogo di scarico")
        compose.onNodeWithText("Completa consegna").assertExists()
        compose.onNodeWithText("Problema").assertExists()
    }

    @Test fun `a pickup is loaded and closed with Completa ritiro`() {
        show(Samples.stops[4])
        seen("Luogo di carico")
        compose.onNodeWithText("Completa ritiro").assertExists()
    }

    @Test fun `a closed stop has no close bar`() {
        show(Samples.stops[0])
        assertEquals(0, count("Completa ritiro"))
        assertEquals(0, count("Problema"))
    }
}
