package eu.carbonstealth.rotta.demo

import eu.carbonstealth.rotta.net.DeliveriesResponse
import eu.carbonstealth.rotta.net.DeliveryRowDto
import eu.carbonstealth.rotta.net.HistoryTripDto
import eu.carbonstealth.rotta.net.HistoryStopsDto
import eu.carbonstealth.rotta.net.NameDto
import eu.carbonstealth.rotta.net.ChecklistTemplateDto
import eu.carbonstealth.rotta.net.ChecklistRunDto
import eu.carbonstealth.rotta.net.ChecklistItemDto
import eu.carbonstealth.rotta.net.CommessaRefDto
import eu.carbonstealth.rotta.net.CustomerDto
import eu.carbonstealth.rotta.net.ParcelDto
import eu.carbonstealth.rotta.net.PlateDto
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.ReadReceiptsDto
import eu.carbonstealth.rotta.net.StopDto
import eu.carbonstealth.rotta.net.TripDto
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * The demo day: a plausible Emilia-Romagna round with fictitious companies and people. Times are built on the
 * phone's "today", so the demo always looks current.
 */
object DemoData {
    /** The office's first message in the demo chat. */
    const val OFFICE_GREETING = "Buongiorno Mario! A Magazzini Reno chiedi di Franco al cancello 3."

    /** The demo company's pre-trip check: optional, so "Inizia viaggio" can skip it. */
    val CHECKLIST = ChecklistTemplateDto(
        id = "demo-checklist",
        required = false,
        items = listOf(
            ChecklistItemDto("demo-q1", 1, "Pneumatici, luci e frecce a posto", critical = true),
            ChecklistItemDto("demo-q2", 2, "Documenti del mezzo e del carico a bordo"),
            ChecklistItemDto("demo-q3", 3, "Cinghie e teli per fissare il carico"),
        ),
    )

    const val TRIP_ID = "00000000-0000-4000-8000-00000000d001"

    /** Tomorrow's trip: only to look at in „Commesse“ (android/SPEC inv. 46); today's trip stays the one driven. */
    const val TOMORROW_ID = "00000000-0000-4000-8000-00000000d002"
    const val COMPANY = "Trasporti Esempio Srl"

    /** The demo company's colour; no logo — the initials show (android/SPEC inv. 42). */
    const val BRAND_COLOR = "#0B6E4F"
    const val DRIVER_FIRST = "Mario"
    const val DRIVER_LAST = "Rossi"
    const val DRIVER_ID = "00000000-0000-4000-8000-00000000d0d0"

    private fun id(n: Int) = "00000000-0000-4000-8000-0000000000%02d".format(n)

    fun stopId(seq: Int) = id(seq)

    private data class Seed(
        val kind: String,
        val name: String,
        val address: String,
        val postal: String,
        val city: String,
        val prov: String,
        val lat: Double,
        val lng: Double,
        val by: LocalTime? = null,
        val from: LocalTime? = null,
        val to: LocalTime? = null,
        val codCents: Long? = null,
        val parcels: Int = 0,
        val goods: String? = null,
        val notes: String? = null,
        val phone: String? = null,
        /** The number of the order the stop came from (server inv. 84), and what the place needs (inv. 86). */
        val order: Int? = null,
        val needs: List<String> = emptyList(),
        val loadingDm: Int? = null,
    )

    /** The demo's orders: number → (the customer's reference, on whose behalf). */
    private val orders = mapOf(
        41 to ("ORD-7781" to "Ceramiche Valsamoggia Spa"),
        42 to (null to "Vetreria del Rubicone Srl"),
        43 to ("PO 2026/118" to "Salumificio Secchia Srl"),
    )

    private fun orderRef(n: Int, year: Int) = orders.getValue(n).let { (ref, customer) ->
        CommessaRefDto("00000000-0000-4000-8000-00000000c0%02d".format(n), n, year, ref, NameDto(customer))
    }

    private val seeds = listOf(
        Seed("PICKUP", "Ceramiche Valsamoggia", "Via Lunga 14", "40053", "Valsamoggia", "BO", 44.5072, 11.1301, from = LocalTime.of(6, 30), to = LocalTime.of(7, 0), parcels = 12, goods = "Piastrelle in gres, 4 bancali", phone = "+39 051 555 0101", order = 41),
        Seed(
            "DELIVERY", "Magazzini Reno", "Via I. Barozzi 8", "40050", "Monteveglio", "BO", 44.4694, 11.0962,
            by = LocalTime.of(8, 0), codCents = 125_000, parcels = 12, goods = "Piastrelle in gres, 4 bancali",
            notes = "Scarico alla rampa 3. In accettazione chiedono il DDT firmato in due copie.", phone = "+39 051 555 0102",
            order = 41, needs = listOf("TAIL_LIFT", "PALLET_JACK"), loadingDm = 48,
        ),
        Seed("DELIVERY", "Ferramenta Corticella", "Via di Corticella 181", "40128", "Bologna", "BO", 44.5302, 11.3504, from = LocalTime.of(10, 0), to = LocalTime.of(12, 0), parcels = 3, goods = "Minuteria e utensili", phone = "+39 051 555 0103"),
        Seed("DELIVERY", "Edil Santerno", "Via Emilia 302", "40026", "Imola", "BO", 44.3531, 11.7140, parcels = 5, goods = "Sacchi di malta, 1 bancale"),
        Seed("PICKUP", "Vetreria del Rubicone", "Via del Lavoro 9", "47039", "Savignano sul Rubicone", "FC", 44.0921, 12.3990, from = LocalTime.of(14, 0), to = LocalTime.of(16, 0), notes = "Vetri fragili: cinghie e angolari a bordo.", order = 42),
        Seed("DELIVERY", "Casa & Cantiere", "Via Tolemaide 4", "47822", "Santarcangelo di Romagna", "RN", 44.0631, 12.4469, to = LocalTime.of(17, 0), codCents = 38_450, parcels = 2, phone = "+39 0541 555 0106"),
        Seed("DELIVERY", "Arredi Marecchia", "Via Marecchiese 77", "47923", "Rimini", "RN", 44.0418, 12.5189, parcels = 1, goods = "Vetrata, 1 cassa", order = 42, needs = listOf("CRANE"), loadingDm = 20),
        // „Rientro in sede“ (server inv. 89): the company's base at the end, so the demo shows all three kinds.
        Seed("RETURN", COMPANY, "Via del Lavoro 8", "40056", "Valsamoggia", "BO", 44.5021, 11.1312),
    )

    /** Tomorrow: cold goods from Modena to Parma, one order. */
    private val tomorrowSeeds = listOf(
        Seed(
            "PICKUP", "Salumificio Secchia", "Via Emilia Est 1220", "41126", "Modena", "MO", 44.6303, 10.9706,
            from = LocalTime.of(6, 0), to = LocalTime.of(7, 0), goods = "Salumi stagionati, 6 bancali", order = 43, needs = listOf("REFRIGERATED"),
        ),
        Seed(
            "DELIVERY", "Gastronomia Ducale", "Via Mantova 93", "43122", "Parma", "PR", 44.8158, 10.3455,
            by = LocalTime.of(10, 0), goods = "Salumi stagionati, 6 bancali", order = 43, needs = listOf("REFRIGERATED", "TAIL_LIFT"), loadingDm = 72,
        ),
    )

    /** The stops of tomorrow's trip; the demo's ops on them are answered like today's (DemoBackend). */
    fun tomorrowStopId(seq: Int) = id(20 + seq)

    fun knownStop(stopId: String): Boolean =
        seeds.indices.any { stopId(it + 1) == stopId } || tomorrowSeeds.indices.any { tomorrowStopId(it + 1) == stopId }

    val profile = ProfileDto(
        active = true,
        legalBasis = "INL_AUTHORIZATION",
        legalReference = "DEMO-0001",
        legalDate = "2026-10-01T00:00:00.000Z",
        samplingSeconds = 300,
        retentionDays = 30,
        maxSessionHours = 14,
        liveViewRoles = listOf("MANAGER", "DISPATCHER"),
        routeView = true,
        routeReconstruction = true,
        accessPurposes = listOf("OPERATIONS", "CUSTOMER_CLAIM"),
        disciplinaryUse = false,
        // Server inv. 107: off, as a company starts — the demo says so instead of staying silent.
        etaFromPositions = false,
        arrivalDetection = false,
        readReceipts = ReadReceiptsDto(noticeDate = "2026-12-01"),
    )

    /**
     * A demo estimate without OSRM: the straight line × 1.3 for the roads, at 55 km/h × 1.15 for a truck. Only the
     * demo uses it; the real numbers come from the server (server inv. 59).
     */
    fun estimate(fromLat: Double, fromLng: Double, toLat: Double, toLng: Double): Pair<Int, Int> {
        val r = 6_371_000.0
        val dLat = Math.toRadians(toLat - fromLat)
        val dLng = Math.toRadians(toLng - fromLng)
        val a = Math.sin(dLat / 2).let { it * it } +
            Math.cos(Math.toRadians(fromLat)) * Math.cos(Math.toRadians(toLat)) * Math.sin(dLng / 2).let { it * it }
        val meters = 2 * r * Math.asin(Math.sqrt(a)) * 1.3
        return meters.toInt() to (meters / (55_000.0 / 3600.0) * 1.15).toInt()
    }

    /** Today's demo trip as a row of "I miei viaggi" (server inv. 60). */
    fun history(t: TripDto): HistoryTripDto {
        val legs = t.stops.mapNotNull { it.legDistanceM }
        val start = t.odometerStartKm
        val end = t.odometerEndKm
        return HistoryTripDto(
            id = t.id,
            date = t.date.take(10),
            reference = t.reference,
            status = t.status,
            plate = t.vehicle?.plate,
            stops = HistoryStopsDto(t.stops.count { it.status == "DONE" }, t.stops.count { it.status == "FAILED" }, t.stops.size),
            odometerStartKm = start,
            odometerEndKm = end,
            drivenKm = if (start != null && end != null) end - start else null,
            routeKm = if (legs.isEmpty()) null else Math.round(legs.sum() / 100.0) / 10.0,
            checklistIssues = t.checklist?.issues,
        )
    }

    /**
     * "Le mie consegne" of the demo (server inv. 78): today's finished delivery stops, nothing in other months.
     * The demo has no office, so nothing is ever checked.
     */
    fun deliveries(t: TripDto, month: String, today: LocalDate): DeliveriesResponse {
        val rows = if (month == today.toString().take(7)) t.stops.filter { it.kind == "DELIVERY" } else emptyList()
        fun row(s: StopDto) = DeliveryRowDto(
            stopId = s.id,
            tripId = t.id,
            reference = t.reference,
            completedAt = s.completedAt ?: Instant.now().toString(),
            name = s.name,
            city = s.city,
            outcomeCode = s.outcomeCode,
        )
        val done = rows.filter { it.status == "DONE" }.map(::row).sortedByDescending { it.completedAt }
        val failed = rows.filter { it.status == "FAILED" }.map(::row).sortedByDescending { it.completedAt }
        return DeliveriesResponse(month, done.size, failed.size, pending = done.size, items = done, failed = failed)
    }

    fun coordsOf(stopId: String): Pair<Double, Double>? =
        seeds.indices.firstOrNull { stopId(it + 1) == stopId }?.let { seeds[it].lat to seeds[it].lng }

    /** The barcodes of a stop: CL 0458 2210 07, 08 … */
    fun barcodes(seq: Int): List<String> = (1..seeds[seq - 1].parcels).map { "CL 0458 22%02d %02d".format(seq * 10, it + 6) }

    private fun stops(tripId: String, list: List<Seed>, ids: (Int) -> String, day: LocalDate, zone: ZoneId, state: DemoState): List<StopDto> {
        fun at(t: LocalTime?) = t?.let { day.atTime(it).atZone(zone).toInstant().toString() }
        return list.mapIndexed { i, s ->
            val seq = i + 1
            val sid = ids(seq)
            val prev = list.getOrNull(i - 1)
            StopDto(
                id = sid,
                tripId = tripId,
                seq = seq,
                kind = s.kind,
                name = s.name,
                address = s.address,
                city = s.city,
                postalCode = s.postal,
                province = s.prov,
                lat = s.lat,
                lng = s.lng,
                windowFrom = at(s.from),
                windowTo = at(s.to),
                requiredAt = at(s.by),
                notes = s.notes,
                goodsDescription = s.goods,
                packageCount = s.parcels.takeIf { it > 0 },
                expectedCents = s.codCents,
                collectedCents = state.collected[sid],
                status = state.status[sid] ?: "PENDING",
                outcomeCode = state.outcome[sid],
                delayEtaAt = state.delays[sid],
                readVersion = state.reads[sid],
                legDistanceM = prev?.let { p -> estimate(p.lat, p.lng, s.lat, s.lng).first },
                legDurationS = prev?.let { p -> estimate(p.lat, p.lng, s.lat, s.lng).second },
                parcels = if (list === seeds) barcodes(seq).map { b -> ParcelDto(b, state.scanned[sid]?.get(b)) } else emptyList(),
                customer = CustomerDto(s.name, s.phone),
                commessa = s.order?.let { orderRef(it, day.year) },
                needs = s.needs,
                loadingDm = s.loadingDm,
            )
        }
    }

    fun trip(day: LocalDate, zone: ZoneId, state: DemoState): TripDto {
        val stops = stops(TRIP_ID, seeds, ::stopId, day, zone, state)
        val open = stops.any { it.status == "PENDING" }
        val status = when {
            !open -> "COMPLETED"
            state.started -> "IN_PROGRESS"
            else -> "PLANNED"
        }
        return TripDto(
            id = TRIP_ID,
            reference = "DEMO-${day.dayOfMonth.toString().padStart(2, '0')}",
            date = "${day}T00:00:00.000Z",
            status = status,
            vehicle = PlateDto("FX 391 EY"),
            stops = stops,
            checklist = state.checklistAt?.let { ChecklistRunDto(it, state.checklistIssues) },
            odometerStartKm = state.odometer["START"],
            odometerEndKm = state.odometer["END"],
        )
    }

    /** Tomorrow's trip, planned; the demo never starts it. */
    fun tomorrow(today: LocalDate, zone: ZoneId, state: DemoState): TripDto {
        val day = today.plusDays(1)
        return TripDto(
            id = TOMORROW_ID,
            reference = "DEMO-${day.dayOfMonth.toString().padStart(2, '0')}",
            date = "${day}T00:00:00.000Z",
            status = "PLANNED",
            vehicle = PlateDto("FX 391 EY"),
            stops = stops(TOMORROW_ID, tomorrowSeeds, ::tomorrowStopId, day, zone, state),
        )
    }
}
