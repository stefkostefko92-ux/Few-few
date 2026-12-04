package eu.carbonstealth.rotta.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.ReadReceiptsDto
import eu.carbonstealth.rotta.ui.home.OptionsActions
import eu.carbonstealth.rotta.ui.home.OptionsContent
import eu.carbonstealth.rotta.ui.home.OptionsUi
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
 * They are the first section of „Opzioni“ (inv. 46), with the read receipts of the stops (inv. 47, server inv. 86).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "+it")
class PrivacyRulesTest {
    @get:Rule val compose = createComposeRule()

    private val noop: () -> Unit = {}
    private val json = Json { ignoreUnknownKeys = true }

    private fun show(profile: ProfileDto) = compose.setContent {
        OptionsContent(OptionsUi(profile, null, "Trasporti Esempio Srl"), OptionsActions({}, {}, {}, noop, noop))
    }

    private fun seen(text: String, substring: Boolean = false) =
        compose.onNodeWithText(text, substring = substring).performScrollTo().assertIsDisplayed()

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

    @Test fun `read receipts off — the driver is told the office does not see the stops opened`() {
        show(Samples.profile.copy(readReceipts = null))
        seen("Conferma di lettura: spenta")
        seen("L'ufficio non vede se hai aperto le fermate.")
        absent("Conferma di lettura: attiva")
    }

    @Test fun `read receipts on — without the time, cleared when the stop closes, with the date of the notice`() {
        show(Samples.profile.copy(readReceipts = ReadReceiptsDto("2026-12-01")))
        seen("Conferma di lettura: attiva")
        seen("senza l'ora", substring = true)
        seen("Si cancella quando la fermata si chiude", substring = true)
        absent("2026-12-01", substring = true)
        absent("Conferma di lettura: spenta")
    }

    @Test fun `read receipts on shows the notice date in the language's format`() {
        show(Samples.profile.copy(readReceipts = ReadReceiptsDto("2026-12-01")))
        val day = java.time.LocalDate.parse("2026-12-01").atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        seen(UiFormat.date(day, java.util.Locale.ITALIAN), substring = true)
    }

    @Test fun `an unparsable notice date is shown as it came`() {
        show(Samples.profile.copy(readReceipts = ReadReceiptsDto("1 dicembre")))
        seen("1 dicembre", substring = true)
    }

    @Test fun `the read receipts line is there without a location basis too`() {
        show(Samples.profile.copy(active = false, readReceipts = ReadReceiptsDto("2026-12-01")))
        seen("Conferma di lettura: attiva")
    }
}
