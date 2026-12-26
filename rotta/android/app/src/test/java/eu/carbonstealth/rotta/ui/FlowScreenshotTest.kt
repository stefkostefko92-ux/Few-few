package eu.carbonstealth.rotta.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.ui.Modifier
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.PasswordRules
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.demo.DemoData
import eu.carbonstealth.rotta.net.AppReleaseDto
import eu.carbonstealth.rotta.net.DeliveriesResponse
import eu.carbonstealth.rotta.net.DeliveryRowDto
import eu.carbonstealth.rotta.net.HistoryStopsDto
import eu.carbonstealth.rotta.net.HistoryTripDto
import eu.carbonstealth.rotta.ui.chat.ChatActions
import eu.carbonstealth.rotta.ui.chat.ChatBubble
import eu.carbonstealth.rotta.ui.chat.ChatContent
import eu.carbonstealth.rotta.ui.chat.ChatUi
import eu.carbonstealth.rotta.ui.checklist.ChecklistActions
import eu.carbonstealth.rotta.ui.checklist.ChecklistContent
import eu.carbonstealth.rotta.ui.checklist.ChecklistUi
import eu.carbonstealth.rotta.ui.deliveries.DeliveriesContent
import eu.carbonstealth.rotta.ui.deliveries.DeliveriesUi
import eu.carbonstealth.rotta.ui.history.TripHistoryContent
import eu.carbonstealth.rotta.ui.history.TripHistoryUi
import eu.carbonstealth.rotta.ui.odometer.OdometerDialog
import eu.carbonstealth.rotta.ui.onboarding.ActivationActions
import eu.carbonstealth.rotta.ui.onboarding.ActivationContent
import eu.carbonstealth.rotta.ui.onboarding.ActivationUi
import eu.carbonstealth.rotta.ui.onboarding.DisclosureContent
import eu.carbonstealth.rotta.ui.onboarding.LoginFields
import eu.carbonstealth.rotta.ui.onboarding.PasswordContent
import eu.carbonstealth.rotta.ui.onboarding.PasswordFields
import eu.carbonstealth.rotta.ui.onboarding.PasswordUi
import eu.carbonstealth.rotta.ui.update.UpdateRequiredContent
import eu.carbonstealth.rotta.update.InstallOutcome
import eu.carbonstealth.rotta.ui.lock.LockContent
import java.time.YearMonth
import org.junit.Test
import org.robolectric.annotation.Config

/** Everything around the tabs: sign-in, chat, checks, the odometer, the chronology, the update and the notice. */
abstract class FlowsBase(tag: String, demoBadge: Boolean = false, dark: Boolean = false) : ShotBase(tag, demoBadge, dark) {
    private val loginActions = ActivationActions({}, noop, noop, noop, noop, noop, demo = noop)

    @Test fun activation() = shot("0_accedi", dim = 0.62f) {
        ActivationContent(
            ActivationUi(language = tag, typing = false, busy = false, error = null),
            LoginFields(TextFieldState("mario.rossi@trasporti-esempio.it"), TextFieldState("k7qm-2hxp"), TextFieldState()),
            loginActions,
        )
    }

    @Test fun activationError() = shot("0_accedi_errore", dim = 0.62f) {
        ActivationContent(
            ActivationUi(language = tag, typing = false, busy = false, error = R.string.login_err_invalid),
            LoginFields(TextFieldState("mario.rossi@trasporti-esempio.it"), TextFieldState(), TextFieldState()),
            loginActions,
        )
    }

    @Test fun activationCode() = shot("0_codice", dim = 0.62f) {
        ActivationContent(
            ActivationUi(language = tag, typing = true, busy = false, error = null),
            LoginFields(TextFieldState(), TextFieldState(), TextFieldState("0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.AbCd")),
            loginActions,
        )
    }

    @Test fun password() = shot("0_nuova_password", dim = 0.62f) {
        val fields = PasswordFields(TextFieldState("k7qm-2hxp-9rtw-4fjd"), TextFieldState("strada-del-po"), TextFieldState("strada-del"))
        PasswordContent(
            PasswordUi(PasswordRules.check("k7qm-2hxp-9rtw-4fjd", "strada-del-po", "strada-del"), busy = false, error = null),
            "Mario Rossi",
            fields,
            save = noop,
            logout = noop,
        )
    }

    @Test fun chat() = shot("8_ufficio", dim = 0.85f) {
        ChatContent(
            ChatUi(
                listOf(
                    ChatBubble(1, fromDriver = false, body = "Buongiorno Mario! A Magazzini Reno chiedi di Franco al cancello 3.", time = "07:12", state = "SENT", readByOffice = false),
                    ChatBubble(2, fromDriver = true, body = "Ok, ci sono tra 20 minuti.", time = "07:15", state = "SENT", readByOffice = true),
                    ChatBubble(3, fromDriver = false, body = "Perfetto. Il cliente paga in contrassegno.", time = "07:16", state = "SENT", readByOffice = false),
                    ChatBubble(4, fromDriver = true, body = "Ricevuto.", time = "07:18", state = "PENDING", readByOffice = false),
                    ChatBubble(5, fromDriver = true, body = "Traffico in A14, 10 minuti di ritardo.", time = "07:40", state = "FAILED", readByOffice = false),
                ),
                companyName = "Trasporti Esempio Srl",
                tooLong = false,
            ),
            TextFieldState(""),
            ChatActions({}, {}, {}),
        )
    }

    @Test fun checklist() = shot("9_controllo", dim = 0.6f) {
        ChecklistContent(
            ChecklistUi(
                items = DemoData.CHECKLIST.items,
                answers = mapOf("demo-q1" to false, "demo-q2" to true),
                notes = mapOf("demo-q1" to TextFieldState("Luce posteriore sinistra rotta"), "demo-q2" to TextFieldState(), "demo-q3" to TextFieldState()),
                required = true,
                tripLabel = "FX 391 EY",
            ),
            ChecklistActions({}, { _, _ -> }, {}, {}),
        )
    }

    @Test fun odometer() = shot("1_km", dim = 0.5f) {
        Box(Modifier.fillMaxSize()) {
            OdometerDialog(OdometerKind.END, TextFieldState("120412"), invalid = false, save = noop, skip = noop)
        }
    }

    @Test fun tripHistory() = shot("4_viaggi", dim = 0.6f) {
        TripHistoryContent(
            TripHistoryUi(
                listOf(
                    HistoryTripDto("T1", "2026-12-02", "DEMO-02", "IN_PROGRESS", "FX 391 EY", HistoryStopsDto(1, 0, 7), 120_000, null, null, 214.6, 1),
                    HistoryTripDto("T0", "2026-12-01", null, "COMPLETED", "FX 391 EY", HistoryStopsDto(6, 1, 7), 119_588, 119_998, 410, 398.2, 0),
                ),
                offline = false,
            ),
            noop,
        )
    }

    @Test fun deliveries() = shot("4_consegne", dim = 0.6f) {
        fun row(id: String, at: String, name: String, city: String, checked: Boolean, outcome: String? = null) =
            DeliveryRowDto(id, "T1", "DEMO-02", at, name, city, outcome, checked)
        DeliveriesContent(
            DeliveriesUi(
                YearMonth.of(2026, 12),
                YearMonth.of(2026, 12),
                DeliveriesResponse(
                    month = "2026-12",
                    total = 3,
                    failedCount = 1,
                    pending = 2,
                    lastCheckAt = "2026-12-01T17:00:00Z",
                    items = listOf(
                        row("s3", "2026-12-02T14:10:00Z", "Casa & Cantiere", "Santarcangelo di Romagna", false),
                        row("s2", "2026-12-02T09:05:00Z", "Ferramenta Corticella", "Bologna", false),
                        row("s1", "2026-12-01T08:30:00Z", "Magazzini Reno", "Monteveglio", true),
                    ),
                    failed = listOf(row("s4", "2026-12-02T10:40:00Z", "Edil Santerno", "Imola", false, "ABSENT")),
                ),
                offline = false,
            ),
            noop,
        ) {}
    }

    @Test fun updateRequired() = shot("0_aggiornamento", dim = 0.6f) {
        UpdateRequiredContent(AppReleaseDto(14, "1.4.0", 12, "0".repeat(64), 9_400_000), busy = false, outcome = InstallOutcome.NeedsPermission) {}
    }

    @Test fun appLock() = shot("0_bloccata") {
        LockContent {}
    }

    @Test fun disclosure() = shot("7_informativa", dim = 0.5f) {
        DisclosureContent(Samples.profile, "Trasporti Esempio Srl", noop, noop)
    }
}

// "+" adds the language to the base screen size instead of replacing it.
@Config(qualifiers = "+it")
class FlowsItalian : FlowsBase("it")

@Config(qualifiers = "+bg")
class FlowsBulgarian : FlowsBase("bg")

@Config(qualifiers = "+ro")
class FlowsRomanian : FlowsBase("ro")

@Config(qualifiers = "+b+es+419")
class FlowsSpanish : FlowsBase("es-419")

@Config(qualifiers = "+en")
class FlowsEnglish : FlowsBase("en")

/** The app as shown with „Prova la demo“: the Demo badge sits next to the sync state. */
@Config(qualifiers = "+it")
class FlowsDemo : FlowsBase("demo-it", demoBadge = true)

/** A small phone with the driver's text at 150 % (android/SPEC inv. 26): nothing may break mid-word or clip. */
@Config(qualifiers = "bg-w360dp-h740dp-xhdpi", fontScale = 1.5f)
class FlowsLargeText : FlowsBase("bg-large")

/** The night theme, chosen in „Aspetto“ (android/SPEC inv. 32). */
@Config(qualifiers = "+it")
class FlowsItalianDark : FlowsBase("it-dark", dark = true)

@Config(qualifiers = "+bg")
class FlowsBulgarianDark : FlowsBase("bg-dark", dark = true)
