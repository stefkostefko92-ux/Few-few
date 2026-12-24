package eu.carbonstealth.rotta.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.ReadReceiptsDto
import eu.carbonstealth.rotta.net.RottaJson
import eu.carbonstealth.rotta.net.TelematicsDto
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
        assertNull(p.etaFromPositions)
        assertNull(p.arrivalDetection)
        assertNull(p.arrivalRadiusM)
        assertNull(p.positionUseClause)
        assertNull(p.telematicsPositions)
        assertNull(p.telematics)
        show(p)
        seen("La vedono: responsabili")
        absent("Percorso del viaggio")
        absent("Motivi di consultazione")
        absent("Nessuno", substring = true)
        absent("Uso disciplinare")
        absent("Arrivo stimato alle fermate")
        absent("Arrivo vicino alla fermata")
        absent("Posizioni dal camion")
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

    /** android/SPEC inv. 52 (server inv. 107). */
    @Test fun `estimated arrival and arrival in the zone on — the radius, the clause, and what they never count for`() {
        show(
            Samples.profile.copy(
                etaFromPositions = true,
                arrivalDetection = true,
                arrivalRadiusM = 250,
                positionUseClause = "Accordo RSU 2026, art. 5.",
            ),
        )
        seen("Arrivo stimato alle fermate")
        seen("il cliente vede solo l'orario arrotondato", substring = true)
        seen("Arrivo vicino alla fermata")
        seen("entro 250 m da una fermata, solo chi in ufficio vede le posizioni", substring = true)
        absent("art. 5..", substring = true)
        assertEquals(2, compose.onAllNodesWithText("Previsto da: Accordo RSU 2026, art. 5.", substring = true).fetchSemanticsNodes().size)
        assertEquals(2, compose.onAllNodesWithText("Non viene usato per le tue ore di lavoro, le trasferte o provvedimenti disciplinari.", substring = true).fetchSemanticsNodes().size)
    }

    @Test fun `both off — the driver is told the positions are not used for them`() {
        show(Samples.profile.copy(etaFromPositions = false, arrivalDetection = false, positionUseClause = null))
        seen("Non attivo: le tue posizioni non servono a stimare l'arrivo.")
        seen("Non attivo: l'ufficio non vede quando arrivi vicino a una fermata.")
        absent("Previsto da", substring = true)
    }

    @Test fun `the app's own JSON reads the new fields as null when missing or null`() {
        val base = """{"active":true,"liveViewRoles":["MANAGER"],"samplingSeconds":300,"retentionDays":30"""
        val old = RottaJson.decodeFromString(ProfileDto.serializer(), "$base}")
        val nulls = RottaJson.decodeFromString(
            ProfileDto.serializer(),
            "$base,\"etaFromPositions\":true,\"arrivalDetection\":true,\"arrivalRadiusM\":null,\"positionUseClause\":null}",
        )
        for (p in listOf(old, nulls)) {
            assertNull(p.arrivalRadiusM)
            assertNull(p.positionUseClause)
        }
        assertNull(old.etaFromPositions)
        assertEquals(true, nulls.etaFromPositions)
    }

    @Test fun `on with no clause or a blank one — the use is stated without „Previsto da“`() {
        // setContent only once per test: the clause changes through state.
        var clause by mutableStateOf<String?>(null)
        compose.setContent {
            OptionsContent(
                OptionsUi(Samples.profile.copy(etaFromPositions = true, arrivalDetection = false, positionUseClause = clause), null, "Trasporti Esempio Srl"),
                OptionsActions({}, {}, {}, noop, noop),
            )
        }
        for (next in listOf(null, "   ", " . ")) {
            clause = next
            compose.waitForIdle()
            seen("il cliente vede solo l'orario arrotondato", substring = true)
            absent("Previsto da", substring = true)
        }
    }

    @Test fun `arrival on without a radius — the app does not invent one`() {
        show(Samples.profile.copy(etaFromPositions = false, arrivalDetection = true, arrivalRadiusM = null))
        absent("Arrivo vicino alla fermata")
        seen("Arrivo stimato alle fermate")
    }

    /** android/SPEC inv. 53 (server inv. 109). */
    @Test fun `positions from the truck on — the provider by name, only in the session, the clause`() {
        show(
            Samples.profile.copy(
                telematicsPositions = true,
                telematicsClause = "Accordo RSU 2026, art. 7.",
                telematics = TelematicsDto("WEBFLEET"),
            ),
        )
        seen("Posizioni dal camion")
        seen("Mentre la sessione del viaggio è aperta e non sei in pausa", substring = true)
        seen("tramite Webfleet: solo il numero del dispositivo, le coordinate e l'ora.", substring = true)
        seen("Previsto da: Accordo RSU 2026, art. 7.", substring = true)
        absent("art. 7..", substring = true)
        absent("Non attivo: le posizioni vengono solo dal telefono.")
    }

    @Test fun `the flag without a provider reads nothing — the driver is told positions come only from the phone`() {
        show(Samples.profile.copy(telematicsPositions = true, telematicsClause = "Accordo, art. 7", telematics = null))
        seen("Posizioni dal camion")
        seen("Non attivo: le posizioni vengono solo dal telefono.")
        absent("art. 7", substring = true)
    }

    @Test fun `the app's own JSON reads the provider, and one this version does not know is shown as sent`() {
        val base = """{"active":true,"liveViewRoles":["MANAGER"],"samplingSeconds":300,"retentionDays":30"""
        val geotab = RottaJson.decodeFromString(
            ProfileDto.serializer(),
            "$base,\"telematicsPositions\":true,\"telematicsClause\":null,\"telematics\":{\"provider\":\"GEOTAB\"}}",
        )
        assertEquals(TelematicsDto("GEOTAB"), geotab.telematics)
        assertNull(geotab.telematicsClause)
        val off = RottaJson.decodeFromString(ProfileDto.serializer(), "$base,\"telematicsPositions\":false,\"telematics\":null}")
        assertEquals(false, off.telematicsPositions)
        assertNull(off.telematics)
        // setContent only once per test: the provider changes through state.
        var provider by mutableStateOf("GEOTAB")
        compose.setContent {
            OptionsContent(
                OptionsUi(Samples.profile.copy(telematicsPositions = true, telematics = TelematicsDto(provider)), null, "Trasporti Esempio Srl"),
                OptionsActions({}, {}, {}, noop, noop),
            )
        }
        seen("tramite Geotab:", substring = true)
        provider = "NUOVO_FORNITORE"
        compose.waitForIdle()
        seen("tramite NUOVO_FORNITORE:", substring = true)
    }
}
