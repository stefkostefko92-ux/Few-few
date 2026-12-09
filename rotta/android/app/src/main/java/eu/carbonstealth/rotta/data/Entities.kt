package eu.carbonstealth.rotta.data

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** Server snapshot of the driver's trips (GET /trips). Replaced on every pull; local actions live in [OutboxOp]. */
@Entity(tableName = "trip")
data class TripEntity(
    @PrimaryKey val id: String,
    val reference: String?,
    /** yyyy-MM-dd */
    val date: String,
    val status: String,
    val notes: String?,
    val vehiclePlate: String?,
    val trailerPlate: String?,
    /** The server's version: a higher one after a pull means the office changed the trip (inv. 34). */
    val version: Int = 0,
    /** When the pre-trip check of this trip reached the server (inv. 38). */
    val checklistAt: Long? = null,
    /** The odometer readings the server has (inv. 40). */
    val odometerStartKm: Int? = null,
    val odometerEndKm: Int? = null,
)

@Entity(tableName = "stop", indices = [Index("tripId")])
data class StopEntity(
    @PrimaryKey val id: String,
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
    val completedAt: Long?,
    val customerName: String?,
    val customerPhone: String?,
    /** Set when the server answered CONFLICT to our closing: the office or another phone closed it first. */
    val conflict: Boolean = false,
    /** The arrival the driver announced with a delay, as the server keeps it (server inv. 57). */
    val delayEtaAt: Long? = null,
    /** The planned leg from the previous stop (server inv. 59). */
    val legDistanceM: Int? = null,
    val legDurationS: Int? = null,
    /** The server's version of the stop: what a STOP_READ says the driver saw (server inv. 86). */
    val version: Int = 0,
    /** The version the server already has as read, or null. */
    val readVersion: Int? = null,
    /** The order the stop came from (server inv. 84) and its customer's name — „Per conto di“ (inv. 86). */
    val commessaId: String? = null,
    val commessaNumber: Int? = null,
    val commessaYear: Int? = null,
    val commessaRef: String? = null,
    val commessaCustomer: String? = null,
    /** What the place needs, comma-separated in the server's order (TAIL_LIFT,PALLET_JACK); "" = nothing. */
    val needs: String = "",
    /** Loading metres in tenths: 65 = 6,5 m. */
    val loadingDm: Int? = null,
)

@Entity(tableName = "parcel", primaryKeys = ["stopId", "barcode"], indices = [Index("stopId")])
data class ParcelEntity(
    val stopId: String,
    val barcode: String,
    val scannedAt: Long?,
)

/** A driver action waiting for the server (android/SPEC inv. 7). */
@Entity(tableName = "outbox", indices = [Index(value = ["opId"], unique = true), Index("stopId")])
data class OutboxOp(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val opId: String,
    /** STOP_COMPLETE, STOP_FAIL, PARCEL_SCAN, STOP_DELAY, STOP_READ, CHECKLIST_SUBMIT or ODOMETER. */
    val type: String,
    val stopId: String,
    /** The outcome of a closing, or the reason of a STOP_DELAY. */
    val outcomeCode: String?,
    val note: String?,
    val collectedCents: Long?,
    val barcode: String?,
    /** Server-corrected time of the action. */
    val at: Long,
    /** PENDING or REJECTED (a 400 that bisection isolated). */
    val state: String = PENDING,
    /** STOP_DELAY: how many minutes late (server inv. 57). */
    val minutes: Int? = null,
    /** CHECKLIST_SUBMIT and ODOMETER: the trip (stopId is empty then). */
    val tripId: String? = null,
    /** ODOMETER: the reading (outcomeCode is START or END). */
    val km: Int? = null,
    /** CHECKLIST_SUBMIT: the template and the answers, as JSON (server inv. 58). */
    val payload: String? = null,
    /** STOP_READ: the version of the stop the driver saw (server inv. 86). */
    val version: Int? = null,
) {
    companion object {
        const val PENDING = "PENDING"
        const val REJECTED = "REJECTED"
    }
}

/** A photo, scan or signature in app-private storage until the server stores it (android/SPEC inv. 22–23). */
@Entity(tableName = "proof", indices = [Index("stopId")])
data class ProofEntity(
    @PrimaryKey val id: String,
    val stopId: String,
    /** PHOTO, SCAN or SIGNATURE. */
    val kind: String,
    val fileName: String,
    val mime: String,
    val createdAt: Long,
    /** PENDING, SENT or REJECTED. */
    val state: String = PENDING,
) {
    companion object {
        const val PENDING = "PENDING"
        const val SENT = "SENT"
        const val REJECTED = "REJECTED"
    }
}

/** The ordered tracking queue: positions and session commands (android/SPEC inv. 17). */
@Entity(tableName = "track_queue", indices = [Index("localSession")])
data class TrackEntity(
    @PrimaryKey(autoGenerate = true) val seq: Long = 0,
    val localSession: String,
    val kind: String,
    val tripId: String?,
    val recordedAt: Long,
    val lat: Double?,
    val lng: Double?,
    val accuracyM: Int?,
)

/** One run of „Inizia viaggio“ … „Fine viaggio“; START maps it to the server session id. */
@Entity(tableName = "track_session")
data class TrackSessionEntity(
    @PrimaryKey val localId: String,
    val tripId: String,
    val serverId: String?,
    val startedAt: Long,
    /** ACTIVE, PAUSED or ENDED. */
    val state: String,
    val lastFixAt: Long? = null,
    /**
     * Server time of the last confirmed START or RESUME. The server judges a fix by its own clock, so a fix stamped
     * before this would be refused; within the clock's half-second error it is stamped at this time instead.
     */
    val notBefore: Long? = null,
) {
    companion object {
        const val ACTIVE = "ACTIVE"
        const val PAUSED = "PAUSED"
        const val ENDED = "ENDED"
    }
}

/**
 * One chat message with the office (android/SPEC inv. 33). A message the driver writes is PENDING with an opId
 * until /sync answers with its server id; one that comes from a pull has [fromServer] set and orders the cursor.
 */
@Entity(
    tableName = "message",
    indices = [Index(value = ["serverId"], unique = true), Index(value = ["opId"], unique = true), Index("createdAt")],
)
data class MessageEntity(
    @PrimaryKey(autoGenerate = true) val localId: Long = 0,
    val serverId: String?,
    val opId: String?,
    val fromDriver: Boolean,
    val body: String,
    val createdAt: Long,
    /** PENDING, SENT or FAILED (a 400 from the server); office messages are SENT. */
    val state: String,
    val readByOfficeAt: Long?,
    /** Came from GET /chat: its createdAt is the server's and moves the `after` cursor. */
    val fromServer: Boolean,
) {
    companion object {
        const val PENDING = "PENDING"
        const val SENT = "SENT"
        const val FAILED = "FAILED"
    }
}


/** The last answer of `GET /hours/{month}` as the server wrote it, for work without a network (android/SPEC inv. 48). */
@Entity(tableName = "hours_cache")
data class HoursCacheEntity(
    @PrimaryKey val month: String,
    val json: String,
    val savedAt: Long,
)
