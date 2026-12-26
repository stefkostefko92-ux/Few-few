package eu.carbonstealth.rotta.data

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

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

    /** The driver's own actions still to send; a STOP_READ is not one (android/SPEC inv. 47). */
    @Query("SELECT COUNT(*) FROM outbox WHERE state = 'PENDING' AND type != 'STOP_READ'")
    fun observePendingCount(): Flow<Int>

    @Query("SELECT COUNT(*) FROM outbox WHERE state = 'PENDING' AND type != 'STOP_READ'")
    suspend fun pendingCount(): Int

    @Query("SELECT MAX(version) FROM outbox WHERE stopId = :stopId AND state = 'PENDING' AND type = 'STOP_READ'")
    suspend fun pendingReadVersion(stopId: String): Int?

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

    /** The hours' operations still in the queue, in order: punches, answers, absences (android/SPEC inv. 48–49). */
    @Query("SELECT * FROM outbox WHERE state = 'PENDING' AND type IN ('SHIFT_PUNCH','HOURS_INFO_ACK','MONTH_CONFIRM','MONTH_DISPUTE','ABSENCE_REQUEST','MALATTIA_NOTICE','ABSENCE_CANCEL') ORDER BY seq")
    fun observeHours(): Flow<List<OutboxOp>>

    @Query("SELECT * FROM outbox WHERE state = 'PENDING' AND type IN ('SHIFT_PUNCH','HOURS_INFO_ACK','MONTH_CONFIRM','MONTH_DISPUTE','ABSENCE_REQUEST','MALATTIA_NOTICE','ABSENCE_CANCEL') ORDER BY seq")
    suspend fun pendingHours(): List<OutboxOp>
}

@Dao
interface HoursDao {
    @Upsert
    suspend fun put(row: HoursCacheEntity)

    @Query("SELECT * FROM hours_cache WHERE month = :month")
    fun observe(month: String): Flow<HoursCacheEntity?>

    @Query("SELECT * FROM hours_cache WHERE month = :month")
    suspend fun get(month: String): HoursCacheEntity?

    /** The newest answer of any month: its last punch and info version are the latest the server told. */
    @Query("SELECT * FROM hours_cache ORDER BY savedAt DESC LIMIT 1")
    suspend fun latest(): HoursCacheEntity?

    @Query("SELECT * FROM hours_cache")
    suspend fun all(): List<HoursCacheEntity>

    @Query("DELETE FROM hours_cache")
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

    @Query("SELECT * FROM proof WHERE id = :id")
    suspend fun byId(id: String): ProofEntity?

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

    /** The server's start replaces the phone's: the run is timed on the server clock from now on (inv. 19). */
    @Query("UPDATE track_session SET serverId = :serverId, notBefore = :notBefore, startedAt = COALESCE(:notBefore, startedAt) WHERE localId = :localId")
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
