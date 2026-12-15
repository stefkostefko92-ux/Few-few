package eu.carbonstealth.rotta.tracking

/** One entry of the ordered tracking queue (android/SPEC inv. 17). */
enum class QueueKind { START, POSITION, BREAK, RESUME, STOP }

data class QueueItem(
    val seq: Long,
    /** Local key of the trip run; START maps it to the server session id. */
    val localSession: String,
    val kind: QueueKind,
    val tripId: String?,
    /** Server-corrected time of the event (inv. 19a). */
    val recordedAt: Long,
    val lat: Double?,
    val lng: Double?,
    val accuracyM: Int?,
)
