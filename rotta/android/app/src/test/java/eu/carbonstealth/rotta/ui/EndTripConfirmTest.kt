package eu.carbonstealth.rotta.ui

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.ui.home.EndTripDialog
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Ending a trip asks first, from the screen and from the notification; the main action answers with a tap. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class EndTripConfirmTest {
    @get:Rule val compose = createComposeRule()

    @Test fun `the trip ends only after the driver confirms`() {
        var ended = 0
        var dismissed = 0
        compose.setContent { MapScreen(emptyList(), seed = 1) { EndTripDialog(onConfirm = { ended++ }, onDismiss = { dismissed++ }) } }
        compose.onNodeWithText("Confermi la fine del viaggio?").assertExists()
        compose.onNodeWithText("Annulla").performClick()
        assertEquals(0, ended)
        assertEquals(1, dismissed)
        compose.onNodeWithText("Fine viaggio").performClick()
        assertEquals(1, ended)
    }

    @Test fun `the main button gives a confirm tap`() {
        val felt = mutableListOf<HapticFeedbackType>()
        val haptics = object : HapticFeedback {
            override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) {
                felt += hapticFeedbackType
            }
        }
        compose.setContent {
            CompositionLocalProvider(LocalHapticFeedback provides haptics) { PrimaryButton("Conferma consegna", null, {}) }
        }
        compose.onNodeWithText("Conferma consegna").performClick()
        assertEquals(listOf(HapticFeedbackType.Confirm), felt)
    }
}
