package eu.carbonstealth.rotta.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/** The columns of the stop detail, shared by both stop queries (android/SPEC inv. 47). */
private const val DETAIL_COLUMNS = """
    s.version, s.readVersion,
    (SELECT MAX(o.version) FROM outbox o WHERE o.stopId = s.id AND o.state = 'PENDING' AND o.type = 'STOP_READ')
        AS pendingReadVersion,
    s.commessaId, s.commessaNumber, s.commessaYear, s.commessaRef, s.commessaCustomer, s.needs, s.loadingDm
"""

/** A stop as the driver sees it: the server state with the local, not yet confirmed action on top. */
data class StopView(
    val id: String,
    val tripId: String,
    val seq: Int,
    val kind: String,
    val name: String,
    val address: String,
    val city: String?,
    val postalCode: String?,
    val province: String?,
    val lat: Double?,
    val lng: Double?,
    val windowFrom: Long?,
    val windowTo: Long?,
    val requiredAt: Long?,
    val notes: String?,
    val goodsDescription: String?,
    val packageCount: Int?,
    val expectedCents: Long?,
    val collectedCents: Long?,
    val status: String,
    val outcomeCode: String?,
    val customerName: String?,
    val customerPhone: String?,
    val conflict: Boolean,
    /** STOP_COMPLETE or STOP_FAIL waiting for the server, or null. */
    val pendingClose: String?,
    val pendingOutcome: String?,
    val parcelsTotal: Int,
    val parcelsScanned: Int,
    /** The server's announced arrival after a delay (inv. 37). */
    val delayEtaAt: Long? = null,
    /** The arrival of a delay still waiting in the queue: it wins over the server's older one. */
    val pendingDelayEtaAt: Long? = null,
    /** The planned leg from the previous stop (inv. 39). */
    val legDistanceM: Int? = null,
    val legDurationS: Int? = null,
    /** The stop detail (android/SPEC inv. 47): the order, what the place needs, the loading metres. */
    val version: Int = 0,
    val readVersion: Int? = null,
    /** The newest STOP_READ still waiting in the queue. */
    val pendingReadVersion: Int? = null,
    val commessaId: String? = null,
    val commessaNumber: Int? = null,
    val commessaYear: Int? = null,
    val commessaRef: String? = null,
    val commessaCustomer: String? = null,
    val needs: String = "",
    val loadingDm: Int? = null,
) {
    /** „42/2026“, or null for a stop the office added by hand. */
    val commessaCode: String?
        get() = if (commessaNumber != null && commessaYear != null) "$commessaNumber/$commessaYear" else null

    val needList: List<StopNeed>
        get() = StopNeeds.decode(needs)

    /** The driver has seen this version: the server has it, or it waits in the queue (android/SPEC inv. 47). */
    val readCurrent: Boolean
        get() = maxOf(readVersion ?: -1, pendingReadVersion ?: -1) >= version

    /** When the driver said it will get there, or null without a delay. */
    val expectedArrival: Long?
        get() = pendingDelayEtaAt ?: delayEtaAt

    /** PENDING, DONE or FAILED, counting the local action. */
    val effectiveStatus: String
        get() = when (pendingClose) {
            "STOP_COMPLETE" -> "DONE"
            "STOP_FAIL" -> "FAILED"
            else -> status
        }
}

@Dao
interface TripDao {
    /** id → version before a pull, to tell new and changed trips apart (inv. 34). */
    @Query("SELECT id, version FROM trip")
    suspend fun versions(): List<TripVersion>

    @Query(
        "SELECT t.id AS id, t.date AS date, t.version AS version, t.status AS status, COALESCE(t.vehiclePlate, t.reference) AS label, " +
            "(SELECT COUNT(*) FROM stop s WHERE s.tripId = t.id) AS stops FROM trip t",
    )
    suspend fun snapshots(): List<TripRow>

    @Query("SELECT * FROM trip ORDER BY date, id")
    fun observeTrips(): Flow<List<TripEntity>>

    @Query("SELECT * FROM trip WHERE id = :id")
    suspend fun trip(id: String): TripEntity?

    @Query(
        """
        SELECT s.id, s.tripId, s.seq, s.kind, s.name, s.address, s.city, s.postalCode, s.province, s.lat, s.lng,
               s.windowFrom, s.windowTo, s.requiredAt, s.notes, s.goodsDescription, s.packageCount, s.expectedCents,
               s.collectedCents, s.status, s.outcomeCode, s.customerName, s.customerPhone, s.conflict,
               (SELECT o.type FROM outbox o WHERE o.stopId = s.id AND o.state = 'PENDING'
                  AND o.type IN ('STOP_COMPLETE', 'STOP_FAIL') ORDER BY o.seq LIMIT 1) AS pendingClose,
               (SELECT o.outcomeCode FROM outbox o WHERE o.stopId = s.id AND o.state = 'PENDING'
                  AND o.type IN ('STOP_COMPLETE', 'STOP_FAIL') ORDER BY o.seq LIMIT 1) AS pendingOutcome,
               (SELECT COUNT(*) FROM parcel p WHERE p.stopId = s.id) AS parcelsTotal,
               (SELECT COUNT(*) FROM parcel p WHERE p.stopId = s.id AND p.scannedAt IS NOT NULL) AS parcelsScanned,
               s.delayEtaAt,
               (SELECT o.at + o.minutes * 60000 FROM outbox o WHERE o.stopId = s.id AND o.state = 'PENDING'
                  AND o.type = 'STOP_DELAY' ORDER BY o.seq DESC LIMIT 1) AS pendingDelayEtaAt,
               s.legDistanceM, s.legDurationS, $DETAIL_COLUMNS
        FROM stop s WHERE s.tripId = :tripId ORDER BY s.seq
        """,
    )
    fun observeStops(tripId: String): Flow<List<StopView>>

    /** Every stop of every trip on the phone, for „Commesse“ (android/SPEC inv. 46): no queue state needed. */
    @Query(
        """
        SELECT s.id, s.tripId, s.seq, s.kind, s.name, s.address, s.city, s.postalCode, s.province, s.lat, s.lng,
               s.windowFrom, s.windowTo, s.requiredAt, s.notes, s.goodsDescription, s.packageCount, s.expectedCents,
               s.collectedCents, s.status, s.outcomeCode, s.customerName, s.customerPhone, s.conflict,
               (SELECT o.type FROM outbox o WHERE o.stopId = s.id AND o.state = 'PENDING'
                  AND o.type IN ('STOP_COMPLETE', 'STOP_FAIL') ORDER BY o.seq LIMIT 1) AS pendingClose,
               NULL AS pendingOutcome, 0 AS parcelsTotal, 0 AS parcelsScanned,
               s.delayEtaAt, NULL AS pendingDelayEtaAt, s.legDistanceM, s.legDurationS, $DETAIL_COLUMNS
        FROM stop s ORDER BY s.tripId, s.seq
        """,
    )
    fun observeAllStops(): Flow<List<StopView>>

    /** After the server applied a STOP_READ: the next pull would say the same (android/SPEC inv. 47). */
    @Query("UPDATE stop SET readVersion = :version WHERE id = :stopId AND (readVersion IS NULL OR readVersion < :version)")
    suspend fun markRead(stopId: String, version: Int)

    @Query("SELECT * FROM parcel WHERE stopId = :stopId ORDER BY barcode")
    fun observeParcels(stopId: String): Flow<List<ParcelEntity>>

    @Query("DELETE FROM trip")
    suspend fun clearTrips()

    @Query("DELETE FROM stop")
    suspend fun clearStops()

    @Query("DELETE FROM parcel")
    suspend fun clearParcels()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertTrips(rows: List<TripEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertStops(rows: List<StopEntity>)

    @Upsert
    suspend fun upsertParcels(rows: List<ParcelEntity>)

    @Query("SELECT id FROM stop WHERE conflict = 1")
    suspend fun conflictedStopIds(): List<String>

    @Query("UPDATE stop SET conflict = 1 WHERE id = :stopId")
    suspend fun markConflict(stopId: String)

    @Query("UPDATE stop SET conflict = 0 WHERE id = :stopId")
    suspend fun clearConflict(stopId: String)

    @Query("UPDATE stop SET status = :status, outcomeCode = :outcomeCode WHERE id = :stopId")
    suspend fun applyServerState(stopId: String, status: String, outcomeCode: String?)
}

data class TripVersion(val id: String, val version: Int)

data class TripRow(val id: String, val date: String, val version: Int, val status: String, val label: String?, val stops: Int)
