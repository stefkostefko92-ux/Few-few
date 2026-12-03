package eu.carbonstealth.rotta.net

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Sync operations: `type` is the discriminator; absent optional fields are omitted (server uses strictObject). */
@Serializable
sealed interface SyncOpDto {
    val opId: String

    @Serializable
    @SerialName("STOP_COMPLETE")
    data class StopComplete(
        override val opId: String,
        val stopId: String,
        val completedAt: String,
        val outcomeCode: String? = null,
        val note: String? = null,
        val collectedCents: Long? = null,
        /** How many proofs the stop has on the phone (server inv. 56). */
        val proofCount: Int? = null,
    ) : SyncOpDto

    @Serializable
    @SerialName("STOP_DELAY")
    data class StopDelay(
        override val opId: String,
        val stopId: String,
        val reason: String,
        val minutes: Int,
        val note: String? = null,
        val reportedAt: String,
    ) : SyncOpDto

    @Serializable
    @SerialName("CHECKLIST_SUBMIT")
    data class ChecklistSubmit(
        override val opId: String,
        val tripId: String,
        val templateId: String,
        val answers: List<ChecklistAnswerDto>,
        val submittedAt: String,
    ) : SyncOpDto

    @Serializable
    @SerialName("ODOMETER")
    data class Odometer(
        override val opId: String,
        val tripId: String,
        val kind: String,
        val km: Int,
        val readAt: String,
    ) : SyncOpDto

    @Serializable
    @SerialName("STOP_FAIL")
    data class StopFail(
        override val opId: String,
        val stopId: String,
        val completedAt: String,
        val outcomeCode: String,
        val note: String? = null,
    ) : SyncOpDto

    /** A message to the office, queued like any other action (android/SPEC inv. 33). */
    @Serializable
    @SerialName("CHAT_SEND")
    data class ChatSend(
        override val opId: String,
        val body: String,
        val sentAt: String,
    ) : SyncOpDto

    @Serializable
    @SerialName("PARCEL_SCAN")
    data class ParcelScan(
        override val opId: String,
        val stopId: String,
        val barcode: String,
        val scannedAt: String,
    ) : SyncOpDto
    /** The driver opened the stop and saw this version of it (server inv. 86); no time, nothing else is sent. */
    @Serializable
    @SerialName("STOP_READ")
    data class StopRead(
        override val opId: String,
        val stopId: String,
        val version: Int,
    ) : SyncOpDto
}

@Serializable data class SyncBody(val ops: List<SyncOpDto>)

@Serializable data class SyncResponse(val results: List<OpResultDto>)

@Serializable
data class StopStateDto(
    val id: String,
    val status: String,
    val version: Int,
    val completedAt: String? = null,
    val outcomeCode: String? = null,
)

@Serializable
data class OpResultDto(
    val opId: String,
    val status: String,
    val stop: StopStateDto? = null,
    /** CHAT_SEND: the server's id of the message, so the next pull does not duplicate it. */
    val messageId: String? = null,
)
