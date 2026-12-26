package eu.carbonstealth.rotta.data

import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.TripDto
import kotlinx.coroutines.flow.Flow

/** The driver's trips: server snapshot plus the local actions on top (android/SPEC inv. 9). */
class TripRepository(private val db: RottaDatabase, private val api: DriverApi) {
    fun trips(): Flow<List<TripEntity>> = db.trips().observeTrips()

    fun stops(tripId: String): Flow<List<StopView>> = db.trips().observeStops(tripId)

    /** Every stop of every trip on the phone, for „Commesse“ (android/SPEC inv. 46). */
    fun allStops(): Flow<List<StopView>> = db.trips().observeAllStops()

    fun parcels(stopId: String): Flow<List<ParcelEntity>> = db.trips().observeParcels(stopId)

    suspend fun pull(): ApiResult<Unit> = when (val r = api.trips()) {
        is ApiResult.Ok -> {
            replace(r.value.trips)
            ApiResult.Ok(Unit)
        }
        is ApiResult.Failure -> r
        ApiResult.Offline -> ApiResult.Offline
        ApiResult.Unauthorized -> ApiResult.Unauthorized
    }

    /** Replaces the snapshot; pending scans and conflict notes survive the pull. */
    suspend fun replace(trips: List<TripDto>) = db.withTransaction {
        val dao = db.trips()
        val conflicted = dao.conflictedStopIds().toSet()
        dao.clearParcels()
        dao.clearStops()
        dao.clearTrips()
        dao.insertTrips(trips.map(::tripRow))
        val stops = trips.flatMap { it.stops }
        dao.insertStops(stops.map { stopRow(it, conflicted) })
        dao.upsertParcels(stops.flatMap { s -> s.parcels.map { ParcelEntity(s.id, it.barcode, Times.parse(it.scannedAt)) } })
        val known = stops.map { it.id }.toSet()
        val local = db.outbox().pendingScans().filter { it.stopId in known && it.barcode != null }
        dao.upsertParcels(local.map { ParcelEntity(it.stopId, it.barcode.orEmpty(), it.at) })
    }

    private fun tripRow(t: TripDto) = TripEntity(
        id = t.id,
        reference = t.reference,
        date = Times.day(t.date),
        status = t.status,
        version = t.version,
        notes = t.notes,
        vehiclePlate = t.vehicle?.plate,
        trailerPlate = t.trailer?.plate,
        checklistAt = t.checklist?.let { Times.parse(it.submittedAt) },
        odometerStartKm = t.odometerStartKm,
        odometerEndKm = t.odometerEndKm,
    )

    private fun stopRow(s: eu.carbonstealth.rotta.net.StopDto, conflicted: Set<String>) = StopEntity(
        id = s.id,
        tripId = s.tripId,
        seq = s.seq,
        kind = s.kind,
        name = s.name,
        address = s.address,
        city = s.city,
        postalCode = s.postalCode,
        province = s.province,
        lat = s.lat,
        lng = s.lng,
        windowFrom = Times.parse(s.windowFrom),
        windowTo = Times.parse(s.windowTo),
        requiredAt = Times.parse(s.requiredAt),
        notes = s.notes,
        goodsDescription = s.goodsDescription,
        packageCount = s.packageCount,
        expectedCents = s.expectedCents,
        collectedCents = s.collectedCents,
        status = s.status,
        outcomeCode = s.outcomeCode,
        completedAt = Times.parse(s.completedAt),
        customerName = s.customer?.name,
        customerPhone = s.customer?.phone,
        conflict = s.id in conflicted,
        delayEtaAt = Times.parse(s.delayEtaAt),
        legDistanceM = s.legDistanceM,
        legDurationS = s.legDurationS,
        version = s.version,
        readVersion = s.readVersion,
        commessaId = s.commessa?.id,
        commessaNumber = s.commessa?.number,
        commessaYear = s.commessa?.year,
        commessaRef = s.commessa?.reference,
        commessaCustomer = s.commessa?.customer?.name,
        needs = StopNeeds.encode(s.needs),
        loadingDm = s.loadingDm,
    )
}
