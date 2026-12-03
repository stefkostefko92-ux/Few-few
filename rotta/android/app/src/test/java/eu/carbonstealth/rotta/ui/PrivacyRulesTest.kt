package eu.carbonstealth.rotta.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.ui.home.PrivacyActions
import eu.carbonstealth.rotta.ui.home.PrivacyContent
import eu.carbonstealth.rotta.ui.home.PrivacyUi
import kotlinx.serialization.json.Json
import androidx.compose.ui.test.onAllNodesWithText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * android/SPEC inv. 45: the driver sees what the office may do with the route — whether it is shown, whether it is
 * rebuilt on roads, for which reasons positions are read and whether disciplinary use is stated (server inv. 83).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class PrivacyRulesTest {
    @get:Rule val compose = createComposeRule()

    private val noop: () -> Unit = {}
    private val json = Json { ignoreUnknownKeys = true }

    private fun show(profile: ProfileDto) = compose.setContent {
        PrivacyContent(PrivacyUi(profile, null, "Trasporti Esempio Srl"), PrivacyActions({}, {}, {}, noop, noop))
    }

    private fun seen(text: String) = compose.onNodeWithText(text).performScrollTo().assertIsDisplayed()

    private fun absent(text: String, substring: Boolean = false) =
        assertEquals(text, 0, compose.onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().size)

    @Test fun `an old server says nothing about the route — the app does not state rules the server never sent`() {
        val p = json.decodeFromString(
            ProfileDto.serializer(),
            """{"active":true,"liveViewRoles":["MANAGER"],"samplingSeconds":300,"retentionDays":30}""",
        )
        assertNull(p.routeView)
        assertNull(p.routeReconstruction)
        assertNull(p.accessPurposes)
        assertNull(p.disciplinaryUse)
        show(p)
        seen("La vedono: responsabili")
        absent("Percorso del viaggio")
        absent("Motivi di consultazione")
        absent("Nessuno", substring = true)
        absent("Uso disciplinare")
    }

    @Test fun `a reason this app does not know is shown as another reason, never as none`() {
        show(Samples.profile.copy(routeView = true, accessPurposes = listOf("AUDIT_X")))
        seen("Altro motivo: chiedi all'azienda")
        absent("Nessuno", substring = true)
    }

    @Test fun `known and unknown reasons together — the known ones by name, the others once`() {
        show(Samples.profile.copy(routeView = true, accessPurposes = listOf("SAFETY", "AUDIT_X", "AUDIT_Y")))
        seen("Sicurezza dell'autista o emergenza, altro motivo: chiedi all'azienda")
    }

    @Test fun `route off and no reasons — the office cannot read positions`() {
        show(Samples.profile.copy(routeView = false, accessPurposes = emptyList()))
        seen("Percorso del viaggio")
        seen("Non visibile all'ufficio")
        seen("Motivi di consultazione")
        seen("Nessuno: l'ufficio non può consultare le posizioni")
        seen("Uso disciplinare")
        seen("No")
    }

    @Test fun `route rebuilt on roads, the reasons in the app language, disciplinary use stated`() {
        show(
            Samples.profile.copy(
                routeView = true,
                routeReconstruction = true,
                accessPurposes = listOf("OPERATIONS", "CUSTOMER_CLAIM"),
                disciplinaryUse = true,
            ),
        )
        seen("Visibile: punti rilevati e percorso ricostruito su strada (stima)")
        seen("Organizzazione del servizio, reclamo di un cliente su una consegna")
        seen("Solo per le posizioni raccolte dopo che l'informativa lo prevede; contano i punti rilevati, non la ricostruzione")
    }

    @Test fun `route shown without rebuilding — only the recorded points`() {
        show(Samples.profile.copy(routeView = true, routeReconstruction = false, accessPurposes = listOf("SAFETY")))
        seen("Visibile: solo i punti rilevati")
        seen("Sicurezza dell'autista o emergenza")
    }
}
