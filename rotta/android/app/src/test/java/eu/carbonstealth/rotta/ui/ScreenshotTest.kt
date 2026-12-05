package eu.carbonstealth.rotta.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.data.DelayReason
import eu.carbonstealth.rotta.data.OdometerKind
import eu.carbonstealth.rotta.data.Outcome
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.ui.complete.CompleteActions
import eu.carbonstealth.rotta.ui.complete.CompleteContent
import eu.carbonstealth.rotta.ui.complete.CompleteForm
import eu.carbonstealth.rotta.ui.complete.SignatureState
import eu.carbonstealth.rotta.data.OutboxOp
import eu.carbonstealth.rotta.data.SHIFT_PUNCH
import eu.carbonstealth.rotta.net.CorrectionDto
import eu.carbonstealth.rotta.net.AbsenceDto
import eu.carbonstealth.rotta.net.HoursDayDto
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.net.HoursWeekDto
import eu.carbonstealth.rotta.ui.hours.ConfirmDialog
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.HoursTotalsDto
import eu.carbonstealth.rotta.net.PunchDto
import eu.carbonstealth.rotta.ui.hours.HoursActions
import eu.carbonstealth.rotta.ui.hours.HoursContent
import eu.carbonstealth.rotta.ui.hours.HoursUiBuilder
import eu.carbonstealth.rotta.ui.hours.NoticeDialog
import eu.carbonstealth.rotta.ui.hours.RequestDialog
import java.time.YearMonth
import eu.carbonstealth.rotta.ui.home.BrandUi
import eu.carbonstealth.rotta.ui.home.CommesseContent
import eu.carbonstealth.rotta.ui.home.CommesseUi
import eu.carbonstealth.rotta.ui.home.DocumentsContent
import eu.carbonstealth.rotta.ui.home.OptionsActions
import eu.carbonstealth.rotta.ui.home.OptionsContent
import eu.carbonstealth.rotta.ui.home.OptionsUi
import eu.carbonstealth.rotta.ui.home.StopsHomeContent
import eu.carbonstealth.rotta.ui.home.Tab
import eu.carbonstealth.rotta.ui.home.TabBar
import eu.carbonstealth.rotta.ui.home.TodayActions
import eu.carbonstealth.rotta.ui.home.TodayUi
import eu.carbonstealth.rotta.ui.stop.DelayChoice
import eu.carbonstealth.rotta.ui.stop.DelayDialog
import eu.carbonstealth.rotta.ui.stop.StopActions
import eu.carbonstealth.rotta.ui.stop.StopContent
import eu.carbonstealth.rotta.ui.stop.StopDetailUi
import eu.carbonstealth.rotta.ui.theme.BrandInk
import eu.carbonstealth.rotta.ui.theme.ThemeMode
import org.junit.Test
import org.robolectric.annotation.Config

/** The four tabs (android/SPEC inv. 46) and a stop from opening to closing (inv. 47). */
abstract class ScreensBase(tag: String, demoBadge: Boolean = false, dark: Boolean = false) : ShotBase(tag, demoBadge, dark) {
    private val today = TodayActions({}, {}, {}, {}, {}, {}, noop)
    private val stopActions = StopActions(noop, {}, {}, noop, noop, noop)

    @Composable
    private fun Tabbed(tab: Tab, content: @Composable (Modifier) -> Unit) = Box(Modifier.fillMaxSize()) {
        content(Modifier.padding(bottom = 86.dp))
        TabBar(tab, {}, Modifier.align(Alignment.BottomCenter).padding(horizontal = 16.dp, vertical = 10.dp), hours = tab == Tab.HOURS)
    }

    private fun day(alerts: Boolean) = if (alerts) {
        TodayUi(Samples.now, "MR", Samples.trip, Samples.stops, null, serviceAlive = false, trackingAllowed = true, pending = 0, online = true, clockWrong = false, demo = demoBadge, askNotifications = true, checklistDue = 3, odometerDue = OdometerKind.START)
    } else {
        TodayUi(Samples.now, "MR", Samples.trip, Samples.stops + Samples.homeStop, Samples.session, serviceAlive = true, trackingAllowed = true, pending = 0, online = true, clockWrong = false, demo = demoBadge, unread = 2, route = RouteEstimate(41_200, 2_760, live = true), brand = BrandUi("Trasporti Esempio Srl", BrandInk.parse("#0B6E4F"), null))
    }

    @Test fun stopsHome() = shot("1_fermate") { Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = false), today, it) } }

    @Test fun stopsHomeAlerts() = shot("1_fermate_avvisi") { Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = true), today, it) } }

    /** „Hai iniziato il turno?“: a trip under way and no shift started today (inv. 48). */
    @Test fun stopsHomeShiftReminder() = shot("1_fermate_turno") {
        Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = false).copy(shiftReminder = true), today, it) }
    }

    @Test fun stopsList() = shot("1_fermate_elenco", scrolls = 2) { Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = false), today, it) } }

    /** „Rientro in sede“ (inv. 47, server inv. 89): only the place, „Naviga“ and „Sono arrivato in sede“. */
    @Test fun returnToBase() = shot("2_rientro", dim = 0.42f) {
        StopContent(Samples.homeStop, 8, 8, emptyList(), stopActions, route = RouteEstimate(52_400, 2_940, live = false))
    }

    private val detail = StopDetailUi(readReceipts = true, origin = Orders.originOf(Samples.stops[1], Samples.stops))

    @Test fun stop() = shot("2_fermata", dim = 0.42f) {
        StopContent(Samples.stops[1], 2, Samples.stops.size, Samples.parcels, stopActions, route = RouteEstimate(6_800, 900, live = false), detail = detail)
    }

    /** The middle of the detail: what the place needs, the goods with the metres, on whose behalf. */
    @Test fun stopDetail() = shot("2_fermata_dettaglio", dim = 0.42f, scrollBy = 440.dp) {
        StopContent(Samples.stops[1], 2, Samples.stops.size, Samples.parcels, stopActions, route = RouteEstimate(6_800, 900, live = false), detail = detail)
    }

    /** The end of the detail: the parcels and where the load comes from. */
    @Test fun stopOrigin() = shot("2_fermata_origine", dim = 0.42f, scrolls = 1) {
        StopContent(Samples.stops[1], 2, Samples.stops.size, Samples.parcels, stopActions, route = RouteEstimate(6_800, 900, live = false), detail = detail)
    }

    @Test fun stopDelayed() = shot("2_fermata_ritardo", dim = 0.42f) {
        StopContent(Samples.stops[1].copy(delayEtaAt = Samples.now + 40 * 60_000L), 2, Samples.stops.size, Samples.parcels, stopActions)
    }

    @Test fun delay() = shot("2_ritardo", dim = 0.42f) {
        Box(Modifier.fillMaxSize()) {
            StopContent(Samples.stops[1], 2, Samples.stops.size, Samples.parcels, stopActions)
            DelayDialog(DelayChoice(DelayReason.TRAFFIC, 45), TextFieldState("Coda in A14 dopo Imola"), {}, noop, noop)
        }
    }

    @Test fun complete() = shot("3_completa", dim = 0.55f) {
        CompleteContent(
            Samples.stops[1],
            CompleteForm(Outcome.DONE),
            Samples.proofs.filter { it.stopId == "S2" },
            SignatureState(),
            TextFieldState("1.250,00"),
            TextFieldState(),
            CompleteActions(noop, {}, noop, noop, noop, noop),
        )
    }

    @Test fun commesse() = shot("5_commesse", dim = 0.5f) {
        val cards = Orders.upcoming(listOf(Samples.trip, Samples.tomorrow), Samples.stops + Samples.tomorrowStops, Samples.day.toString())
        Tabbed(Tab.COMMESSE) { CommesseContent(CommesseUi(cards, Samples.day), noop, noop, it) }
    }

    private val december = YearMonth.of(2026, 12)

    /** 12:00 in Rome on 4 December: the day of the sample punches. */
    private val shotNow = java.time.Instant.parse("2026-12-04T11:00:00Z").toEpochMilli()

    private fun days(count: Int, source: (Int) -> String?) = (1..count).map {
        HoursDayDto(
            date = "2026-11-%02d".format(it), source = source(it), workMin = 470 + it * 3, ordinaryMin = 470, holiday = it == 1,
            warnings = if (it == 3) listOf("NO_BREAK_6H") else emptyList(),
        )
    }

    private fun hoursSnapshot(status: String, read: Boolean, month: String = "2026-12") = HoursResponse(
        enabled = true, punches = true, month = month, status = status, version = 3,
        info = HoursInfoDto(
            "2026-12:ab12cd34", read, "Trasporti Esempio Srl", "Via Roma 1, 20100 Milano (MI)", "privacy@esempio.example", "dpo@esempio.example",
            "Studio Bianchi", disciplinary = false, retentionYears = 5, noticeUrl = "https://esempio.example/informativa", absences = true,
            trasferte = true, base = "Milano, IT", textRev = 1, trasfertista = false,
        ),
        weeks = listOf(HoursWeekDto("2026-11-23"), HoursWeekDto("2026-11-30")),
        corrections = listOf(CorrectionDto("PUNCH_ADDED", "2026-11-03", "2026-11-03T05:00:00.000Z", punchKind = "START", reason = "Telefono scarico")),
        days = days(4) { listOf("TACHO", "APP", "MIXED", "OFFICE")[it - 1] },
        totals = HoursTotalsDto(workMin = 9_620, ordinaryMin = 9_000, overtimeMin = 620, nightMin = 240, holidayMin = 480, sundayMin = 0),
        today = listOf(PunchDto("START", "2026-12-04T06:00:00.000Z", "APP"), PunchDto("BREAK_START", "2026-12-04T10:00:00.000Z", "APP")),
        lastPunch = PunchDto("BREAK_START", "2026-12-04T10:00:00.000Z"),
    )

    private val absences = listOf(
        AbsenceDto("a1", "FERIE", "2026-12-21", "2026-12-24", null, "REQUESTED", "DRIVER", false),
        AbsenceDto("a2", "MALATTIA", "2026-12-01", "2026-12-02", null, "APPROVED", "DRIVER", true),
        AbsenceDto("a3", "PERMESSO", "2026-12-03", "2026-12-03", 120, "APPROVED", "OFFICE", false),
    )

    /** „Assenze“ (inv. 49): the own records with their state; the request still waiting can be withdrawn. */
    @Test fun hoursAbsences() = shot("7_ore_assenze", dim = 0.5f, scrollBy = 400.dp) {
        val ui = HoursUiBuilder.build(december, december, hoursSnapshot("OPEN", read = true).copy(absences = absences), emptyList(), null, false, shotNow)
        Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
    }

    /** „Chiedi ferie o permesso“: the kind, the days by steps, the hours for one day. */
    @Test fun hoursAbsenceRequest() = shot("7_ore_ferie", dim = 0.5f) {
        Box(Modifier.fillMaxSize()) {
            Tabbed(Tab.HOURS) { }
            RequestDialog(java.time.LocalDate.of(2026, 12, 4), androidx.compose.ui.platform.LocalConfiguration.current.locales[0], {}, { _, _, _, _ -> })
        }
    }

    /** „Comunica malattia o infortunio sul lavoro“: only the protocol number, never a diagnosis; CCNL Logistica's reminder. */
    @Test fun hoursAbsenceNotice() = shot("7_ore_malattia", dim = 0.5f) {
        Box(Modifier.fillMaxSize()) {
            Tabbed(Tab.HOURS) { }
            NoticeDialog(
                java.time.LocalDate.of(2026, 12, 4), androidx.compose.ui.platform.LocalConfiguration.current.locales[0], logistica = true, {},
                { _, _, _, _ -> },
            )
        }
    }

    /** „Ore“ before the first punch: only the information and „Ho letto“ (inv. 48). */
    @Test fun hoursInfo() = shot("7_ore_informativa", dim = 0.5f) {
        val ui = HoursUiBuilder.build(december, december, hoursSnapshot("OPEN", read = false), emptyList(), null, false, shotNow)
        Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
    }

    /** The information further down: „Assenze“ and „Trasferte“ — from stops and shift times, never GPS (inv. 49–50). */
    @Test fun hoursInfoTrips() = shot("7_ore_informativa_trasferte", dim = 0.5f, scrollBy = 900.dp) {
        val ui = HoursUiBuilder.build(december, december, hoursSnapshot("OPEN", read = false), emptyList(), null, false, shotNow)
        Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
    }

    /** The shift card: the punches of today, one still „da inviare“, and the next allowed ones. */
    @Test fun hoursShift() = shot("7_ore_turno", dim = 0.5f) {
        val queued = OutboxOp(opId = "p1", type = SHIFT_PUNCH, stopId = "", outcomeCode = "BREAK_END", note = null, collectedCents = null, barcode = null, at = java.time.Instant.parse("2026-12-04T10:30:00Z").toEpochMilli())
        val ui = HoursUiBuilder.build(december, december, hoursSnapshot("OPEN", read = true), listOf(queued), null, false, shotNow)
        Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
    }

    /** A closed month waiting for the driver: „Da confermare“, the days, „Confermo“ and „Segnalo un errore“. */
    @Test fun hoursMonthToConfirm() = shot("7_ore_mese", dim = 0.5f) {
        val ui = HoursUiBuilder.build(YearMonth.of(2026, 11), december, hoursSnapshot("CLOSED", read = true, month = "2026-11"), emptyList(), null, false, shotNow)
        Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
    }

    /** „Confermo“ → „Sì“: the hours at other employers, week by week (art. 4 c. 4 D.Lgs. 234/2007). */
    @Test fun hoursConfirmWeeks() = shot("7_ore_conferma", dim = 0.5f) {
        val snapshot = hoursSnapshot("CLOSED", read = true, month = "2026-11")
        val ui = HoursUiBuilder.build(YearMonth.of(2026, 11), december, snapshot, emptyList(), null, false, shotNow)
        Box(Modifier.fillMaxSize()) {
            Tabbed(Tab.HOURS) { HoursContent(ui, HoursActions(), it) }
            ConfirmDialog(snapshot.weeks, androidx.compose.ui.platform.LocalConfiguration.current.locales[0], {}, { _, _ -> }, startOnWeeks = true)
        }
    }

    @Test fun documents() = shot("6_documenti", dim = 0.5f) {
        Tabbed(Tab.DOCUMENTS) { DocumentsContent(Samples.proofs, Samples.stops.associate { s -> s.id to s.name }, it) }
    }

    @Test fun options() = shot("4_opzioni", dim = 0.5f) {
        Tabbed(Tab.OPTIONS) {
            OptionsContent(
                OptionsUi(Samples.profile, Samples.session, "Trasporti Esempio Srl", if (dark) ThemeMode.DARK else ThemeMode.LIGHT),
                OptionsActions({}, {}, {}, noop, noop),
                it,
            )
        }
    }
}

// "+" adds the language to the base screen size instead of replacing it.
@Config(qualifiers = "+it")
class ScreensItalian : ScreensBase("it")

@Config(qualifiers = "+bg")
class ScreensBulgarian : ScreensBase("bg")

@Config(qualifiers = "+ro")
class ScreensRomanian : ScreensBase("ro")

@Config(qualifiers = "+b+es+419")
class ScreensSpanish : ScreensBase("es-419")

@Config(qualifiers = "+en")
class ScreensEnglish : ScreensBase("en")

/** The app as shown with „Prova la demo“: the Demo badge sits next to the sync state. */
@Config(qualifiers = "+it")
class ScreensDemo : ScreensBase("demo-it", demoBadge = true)

/** A small phone with the driver's text at 150 % (android/SPEC inv. 26): nothing may break mid-word or clip. */
@Config(qualifiers = "bg-w360dp-h740dp-xhdpi", fontScale = 1.5f)
class ScreensLargeText : ScreensBase("bg-large")

/** The night theme, chosen in „Aspetto“ (android/SPEC inv. 32). */
@Config(qualifiers = "+it")
class ScreensItalianDark : ScreensBase("it-dark", dark = true)

@Config(qualifiers = "+bg")
class ScreensBulgarianDark : ScreensBase("bg-dark", dark = true)

/** Text at 200 % (android/SPEC inv. 26): the kind of each stop leaves its tile for a line of its own, whole words. */
@Config(qualifiers = "bg-w360dp-h740dp-xhdpi", fontScale = 2.0f)
class StopsHugeText : ShotBase("bg-huge") {
    private val today = TodayActions({}, {}, {}, {}, {}, {}, noop)
    private val day = TodayUi(Samples.now, "MR", Samples.trip, Samples.stops + Samples.homeStop, Samples.session, serviceAlive = true, trackingAllowed = true, pending = 0, online = true, clockWrong = false, demo = false, route = RouteEstimate(41_200, 2_760, live = true))

    @Test fun stopsList() = shot("1_fermate_elenco", scrolls = 2) { StopsHomeContent(day, today) }
}
