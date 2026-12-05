package eu.carbonstealth.rotta.ui

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import eu.carbonstealth.rotta.ui.home.Tab
import eu.carbonstealth.rotta.ui.home.TabBar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The tab bar (android/SPEC inv. 46): Fermate, Commesse, Documenti, Opzioni left to right, every tab named. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "it-w393dp-h852dp")
class TabBarTest {
    @get:Rule val compose = createComposeRule()

    private val names = listOf("Fermate", "Commesse", "Documenti", "Opzioni")
    private val isTab = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab)

    @Test fun `the bar draws Fermate, Commesse, Documenti, Opzioni left to right with Fermate selected`() {
        compose.setContent { TabBar(Tab.START, {}) }
        val tabs = compose.onAllNodes(isTab).fetchSemanticsNodes()
        assertEquals(4, tabs.size)
        val lefts = names.map { compose.onNodeWithText(it).fetchSemanticsNode().boundsInRoot.left }
        assertEquals(lefts.sorted(), lefts)
        compose.onNodeWithText("Fermate").assertIsSelected()
    }
}

/** „Ore“ (android/SPEC inv. 48) sits between Commesse and Documenti, and only when the server turned it on. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "it-w393dp-h852dp")
class TabBarHoursTest {
    @get:Rule val compose = createComposeRule()

    private val isTab = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab)

    @Test fun `with the hours on the bar has five tabs with Ore between Commesse and Documenti`() {
        compose.setContent { TabBar(Tab.START, {}, hours = true) }
        assertEquals(5, compose.onAllNodes(isTab).fetchSemanticsNodes().size)
        val names = listOf("Fermate", "Commesse", "Ore", "Documenti", "Opzioni")
        val lefts = names.map { compose.onNodeWithText(it).fetchSemanticsNode().boundsInRoot.left }
        assertEquals(lefts.sorted(), lefts)
    }

    @Test fun `without them Ore is not drawn`() {
        compose.setContent { TabBar(Tab.START, {}) }
        assertTrue(compose.onAllNodesWithText("Ore").fetchSemanticsNodes().isEmpty())
    }
}

/** With large text only the selected tab shows its label; TalkBack still reads every tab's name (inv. 26). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "it-w360dp-h740dp", fontScale = 1.5f)
class TabBarLargeTextTest {
    @get:Rule val compose = createComposeRule()

    @Test fun `only the selected tab shows its label and the others are named for TalkBack`() {
        compose.setContent { TabBar(Tab.COMMESSE, {}) }
        compose.onNodeWithText("Commesse").assertIsSelected()
        for (name in listOf("Fermate", "Documenti", "Opzioni")) {
            assertTrue(compose.onAllNodesWithText(name).fetchSemanticsNodes().isEmpty())
            compose.onNodeWithContentDescription(name).assertExists()
        }
    }
}
