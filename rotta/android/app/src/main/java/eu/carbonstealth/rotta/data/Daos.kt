package eu.carbonstealth.rotta.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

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
) {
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
               s.legDistanceM, s.legDurationS
        FROM stop s WHERE s.tripId = :tripId ORDER BY s.seq
        """,
    )
    fun observeStops(tripId: String): Flow<List<StopView>>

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

@Dao
interface OutboxDao {
    @Insert
    suspend fun insert(op: OutboxOp): Long

    /** Trips whose pre-trip check waits for the server (inv. 38). */
    @Query("SELECT tripId FROM outbox WHERE type = 'CHECKLIST_SUBMIT' AND state = 'PENDING' AND tripId IS NOT NULL")
    fun observeChecklistPending(): Flow<List<String>>

    @Query("SELECT COUNT(*) FROM outbox WHERE type = 'CHECKLIST_SUBMIT' AND state = 'PENDING' AND tripId = :tripId")
    suspend fun checklistPendingCount(tripId: String): Int

    /** An odometer reading still in the queue for the trip, START or END (inv. 40). */
    @Query("SELECT km FROM outbox WHERE type = 'ODOMETER' AND state = 'PENDING' AND tripId = :tripId AND outcomeCode = :kind LIMIT 1")
    suspend fun pendingOdometer(tripId: String, kind: String): Int?

    @Query("SELECT * FROM outbox WHERE type = 'ODOMETER' AND state = 'PENDING'")
    fun observeOdometer(): Flow<List<OutboxOp>>

    @Query("SELECT * FROM outbox WHERE state = 'PENDING' ORDER BY seq")
    suspend fun pending(): List<OutboxOp>

    @Query("SELECT COUNT(*) FROM outbox WHERE state = 'PENDING'")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM outbox WHERE state = 'PENDING'")
    suspend fun pendingCount(): Int

    @Query("SELECT * FROM outbox WHERE state = 'PENDING' AND type = 'PARCEL_SCAN'")
    suspend fun pendingScans(): List<OutboxOp>

    @Query("DELETE FROM outbox WHERE opId IN (:opIds)")
    suspend fun delete(opIds: List<String>)

    @Query("UPDATE outbox SET state = 'REJECTED' WHERE opId IN (:opIds)")
    suspend fun reject(opIds: List<String>)

    @Query("SELECT COUNT(*) FROM outbox WHERE stopId = :stopId AND state = 'PENDING' AND type IN ('STOP_COMPLETE','STOP_FAIL')")
    suspend fun pendingCloseCount(stopId: String): Int

    @Query("DELETE FROM outbox")
    suspend fun clear()
}

@Dao
interface ProofDao {
    @Insert
    suspend fun insert(proof: ProofEntity)

    @Query("SELECT * FROM proof WHERE state = 'PENDING' ORDER BY createdAt")
    suspend fun pending(): List<ProofEntity>

    @Query("SELECT * FROM proof WHERE createdAt >= :since ORDER BY createdAt DESC")
    fun observeSince(since: Long): Flow<List<ProofEntity>>

    @Query("SELECT * FROM proof WHERE stopId = :stopId ORDER BY createdAt")
    fun observeForStop(stopId: String): Flow<List<ProofEntity>>

    @Query("SELECT COUNT(*) FROM proof WHERE state = 'PENDING'")
    suspend fun pendingCount(): Int

    /** Photos, scans and the signature of a stop, sent or not: the POD email waits for all of them (server inv. 56). */
    @Query("SELECT COUNT(*) FROM proof WHERE stopId = :stopId AND state != 'REJECTED'")
    suspend fun countForStop(stopId: String): Int

    @Query("UPDATE proof SET state = :state WHERE id = :id")
    suspend fun setState(id: String, state: String)

    @Query("DELETE FROM proof WHERE id = :id")
    suspend fun delete(id: String)

    @Query("DELETE FROM proof WHERE state != 'PENDING' AND createdAt < :before")
    suspend fun purgeSettled(before: Long)

    @Query("SELECT * FROM proof")
    suspend fun all(): List<ProofEntity>

    @Query("DELETE FROM proof")
    suspend fun clear()
}

@Dao
interface TrackDao {
    @Insert
    suspend fun insert(item: TrackEntity): Long

    @Query("SELECT * FROM track_queue ORDER BY seq LIMIT :limit")
    suspend fun head(limit: Int): List<TrackEntity>

    @Query("DELETE FROM track_queue WHERE seq IN (:seqs)")
    suspend fun delete(seqs: List<Long>)

    @Query("DELETE FROM track_queue WHERE localSession = :localSession")
    suspend fun deleteSession(localSession: String)

    /** START or RESUME not yet confirmed by the server: a fix taken now would land before it (inv. 17). */
    @Query("SELECT COUNT(*) FROM track_queue WHERE localSession = :localSession AND kind IN ('START', 'RESUME')")
    suspend fun unconfirmed(localSession: String): Int

    @Query("DELETE FROM track_queue WHERE kind = 'POSITION'")
    suspend fun deletePositions()

    @Query("SELECT COUNT(*) FROM track_queue WHERE kind = 'POSITION'")
    suspend fun positionCount(): Int

    /** Cap of inv. 19: the oldest positions go first. */
    @Query(
        "DELETE FROM track_queue WHERE seq IN (SELECT seq FROM track_queue WHERE kind = 'POSITION' ORDER BY seq LIMIT :n)",
    )
    suspend fun dropOldestPositions(n: Int)

    @Query("SELECT COUNT(*) FROM track_queue")
    suspend fun count(): Int

    @Query("DELETE FROM track_queue")
    suspend fun clear()

    @Upsert
    suspend fun upsertSession(session: TrackSessionEntity)

    @Query("SELECT * FROM track_session WHERE localId = :localId")
    suspend fun session(localId: String): TrackSessionEntity?

    @Query("SELECT * FROM track_session WHERE state != 'ENDED' ORDER BY startedAt DESC LIMIT 1")
    suspend fun openSession(): TrackSessionEntity?

    @Query("SELECT * FROM track_session WHERE state != 'ENDED' ORDER BY startedAt DESC LIMIT 1")
    fun observeOpenSession(): Flow<TrackSessionEntity?>

    @Query("SELECT localId, serverId FROM track_session WHERE serverId IS NOT NULL")
    suspend fun serverIds(): List<SessionIds>

    @Query("UPDATE track_session SET serverId = :serverId, notBefore = :notBefore WHERE localId = :localId")
    suspend fun setServerId(localId: String, serverId: String, notBefore: Long?)

    @Query("UPDATE track_session SET notBefore = :notBefore WHERE localId = :localId")
    suspend fun setNotBefore(localId: String, notBefore: Long)

    @Query("UPDATE track_session SET state = :state WHERE localId = :localId")
    suspend fun setState(localId: String, state: String)

    @Query("UPDATE track_session SET lastFixAt = :at WHERE localId = :localId")
    suspend fun setLastFix(localId: String, at: Long)

    @Query("UPDATE track_session SET state = 'ENDED' WHERE state != 'ENDED'")
    suspend fun endAll()

    @Query("DELETE FROM track_session WHERE state = 'ENDED' AND localId NOT IN (SELECT localSession FROM track_queue)")
    suspend fun purgeEnded()

    @Query("DELETE FROM track_session")
    suspend fun clearSessions()

    @Transaction
    suspend fun wipe() {
        clear()
        clearSessions()
    }
}

data class SessionIds(val localId: String, val serverId: String)

@Dao
interface ChatDao {
    @Query("SELECT * FROM message ORDER BY createdAt, localId")
    fun observeAll(): Flow<List<MessageEntity>>

    /** Office messages newer than the last time the driver had the chat open. */
    @Query("SELECT COUNT(*) FROM message WHERE fromDriver = 0 AND createdAt > :seenAt")
    fun observeUnread(seenAt: Long): Flow<Int>

    @Query("SELECT * FROM message WHERE state = 'PENDING' ORDER BY localId")
    suspend fun pending(): List<MessageEntity>

    @Insert
    suspend fun insert(message: MessageEntity): Long

    @Query("UPDATE message SET state = 'SENT', serverId = :serverId WHERE opId = :opId")
    suspend fun markSent(opId: String, serverId: String?)

    @Query("DELETE FROM message WHERE opId = :opId")
    suspend fun deleteByOpId(opId: String)

    /**
     * The server's answer to CHAT_SEND. If a pull already brought the server's copy (the first answer was lost),
     * that copy stays and the local row goes: one message, and no second row with the same server id.
     */
    @Transaction
    suspend fun settle(opId: String, serverId: String?) {
        if (serverId != null && byServerId(serverId) != null) deleteByOpId(opId) else markSent(opId, serverId)
    }

    @Query("UPDATE message SET state = 'FAILED' WHERE opId IN (:opIds)")
    suspend fun markFailed(opIds: List<String>)

    @Query("UPDATE message SET state = 'PENDING' WHERE localId = :localId AND state = 'FAILED'")
    suspend fun retry(localId: Long)

    @Query("SELECT * FROM message WHERE serverId = :serverId")
    suspend fun byServerId(serverId: String): MessageEntity?

    @Query(
        "UPDATE message SET createdAt = :createdAt, readByOfficeAt = :readByOfficeAt, fromServer = 1, state = 'SENT' " +
            "WHERE serverId = :serverId",
    )
    suspend fun refresh(serverId: String, createdAt: Long, readByOfficeAt: Long?)

    @Query("SELECT MAX(createdAt) FROM message WHERE fromServer = 1")
    suspend fun cursor(): Long?

    @Query("DELETE FROM message WHERE createdAt < :before")
    suspend fun purgeBefore(before: Long)

    @Query("DELETE FROM message")
    suspend fun clear()
}

data class TripVersion(val id: String, val version: Int)

data class TripRow(val id: String, val date: String, val version: Int, val status: String, val label: String?, val stops: Int)

