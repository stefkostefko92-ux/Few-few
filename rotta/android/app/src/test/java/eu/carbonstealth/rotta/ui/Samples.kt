package eu.carbonstealth.rotta.ui

import eu.carbonstealth.rotta.data.ParcelEntity
import eu.carbonstealth.rotta.data.ProofEntity
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.data.TrackSessionEntity
import eu.carbonstealth.rotta.data.TripEntity
import eu.carbonstealth.rotta.net.ProfileDto
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** Test data for the screenshots: a plausible Emilia-Romagna day (fictitious companies and people). */
object Samples {
    private val zone = ZoneId.systemDefault()
    val day: LocalDate = LocalDate.of(2026, 12, 2)
    fun at(h: Int, m: Int): Long = day.atTime(LocalTime.of(h, m)).atZone(zone).toInstant().toEpochMilli()
    val now = at(8, 0)

    val trip = TripEntity("T1", "VG-2026-1202", day.toString(), "IN_PROGRESS", null, "FX 391 EY", null)

    private fun stop(
        id: String,
        seq: Int,
        kind: String,
        name: String,
        address: String,
        postal: String,
        city: String,
        prov: String,
        lat: Double,
        lng: Double,
        status: String = "PENDING",
        requiredAt: Long? = null,
        from: Long? = null,
        to: Long? = null,
        cod: Long? = null,
        parcels: Int = 0,
        scanned: Int = 0,
        notes: String? = null,
        goods: String? = null,
        phone: String? = "+39 051 000 0000",
    ) = StopView(
        id, "T1", seq, kind, name, address, city, postal, prov, lat, lng, from, to, requiredAt, notes, goods, parcels.takeIf { it > 0 },
        cod, null, status, if (status == "DONE") "DONE" else null, name, phone, false, null, null, parcels, scanned,
    )

    val stops = listOf(
        stop("S1", 1, "PICKUP", "Ceramiche Valsamoggia", "Via Lunga 14", "40053", "Valsamoggia", "BO", 44.507, 11.13, status = "DONE", parcels = 12, scanned = 12),
        stop(
            "S2", 2, "DELIVERY", "Magazzini Reno", "Via I. Barozzi 8", "40050", "Monteveglio", "BO", 44.469, 11.096,
            requiredAt = at(8, 0), cod = 125_000, parcels = 12, scanned = 8,
            notes = "Scarico alla rampa 3. In accettazione chiedono il DDT firmato in due copie.", goods = "Piastrelle in gres, 4 bancali",
        ),
        stop("S3", 3, "DELIVERY", "Ferramenta Corticella", "Via di Corticella 181", "40128", "Bologna", "BO", 44.53, 11.35, from = at(10, 0), to = at(12, 0), parcels = 3),
        stop("S4", 4, "DELIVERY", "Edil Santerno", "Via Emilia 302", "40026", "Imola", "BO", 44.35, 11.71, parcels = 5),
        stop("S5", 5, "PICKUP", "Vetreria del Rubicone", "Via del Lavoro 9", "47039", "Savignano sul Rubicone", "FC", 44.09, 12.40),
        stop("S6", 6, "DELIVERY", "Casa & Cantiere", "Via Tolemaide 4", "47822", "Santarcangelo di Romagna", "RN", 44.06, 12.45, to = at(17, 0), parcels = 2),
        stop("S7", 7, "DELIVERY", "Arredi Marecchia", "Via Marecchiese 77", "47923", "Rimini", "RN", 44.04, 12.52, parcels = 1),
    )

    val parcels = (7..18).map { n -> ParcelEntity("S2", "CL 0458 2210 %02d".format(n), if (n <= 14) at(7, 40) else null) }

    val session = TrackSessionEntity("L1", "T1", "S-1", startedAt = at(6, 48), state = TrackSessionEntity.ACTIVE, lastFixAt = at(7, 58))

    val profile = ProfileDto(
        active = true,
        legalBasis = "INL_AUTHORIZATION",
        legalReference = "BO-2026-0042",
        legalDate = "2026-10-01T00:00:00.000Z",
        samplingSeconds = 300,
        retentionDays = 30,
        maxSessionHours = 14,
        liveViewRoles = listOf("MANAGER", "DISPATCHER"),
        routeView = true,
        routeReconstruction = true,
        accessPurposes = listOf("OPERATIONS", "CUSTOMER_CLAIM"),
        disciplinaryUse = false,
    )

    val proofs = listOf(
        ProofEntity("P1", "S1", "SIGNATURE", "p1.png", "image/png", at(6, 31), ProofEntity.SENT),
        ProofEntity("P2", "S1", "SCAN", "p2.jpg", "image/jpeg", at(6, 30), ProofEntity.SENT),
        ProofEntity("P3", "S2", "PHOTO", "p3.jpg", "image/jpeg", at(7, 52), ProofEntity.PENDING),
    )
}
