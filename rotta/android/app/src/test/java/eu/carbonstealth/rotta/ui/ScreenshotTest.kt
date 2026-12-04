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
        TabBar(tab, {}, Modifier.align(Alignment.BottomCenter).padding(horizontal = 16.dp, vertical = 10.dp))
    }

    private fun day(alerts: Boolean) = if (alerts) {
        TodayUi(Samples.now, "MR", Samples.trip, Samples.stops, null, serviceAlive = false, trackingAllowed = true, pending = 0, online = true, clockWrong = false, demo = demoBadge, askNotifications = true, checklistDue = 3, odometerDue = OdometerKind.START)
    } else {
        TodayUi(Samples.now, "MR", Samples.trip, Samples.stops + Samples.homeStop, Samples.session, serviceAlive = true, trackingAllowed = true, pending = 0, online = true, clockWrong = false, demo = demoBadge, unread = 2, route = RouteEstimate(41_200, 2_760, live = true), brand = BrandUi("Trasporti Esempio Srl", BrandInk.parse("#0B6E4F"), null))
    }

    @Test fun stopsHome() = shot("1_fermate") { Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = false), today, it) } }

    @Test fun stopsHomeAlerts() = shot("1_fermate_avvisi") { Tabbed(Tab.STOPS) { StopsHomeContent(day(alerts = true), today, it) } }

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
