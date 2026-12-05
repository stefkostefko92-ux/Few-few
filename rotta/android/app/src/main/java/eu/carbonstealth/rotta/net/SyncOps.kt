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

    /** A punch of the shift (server inv. 91): the kind and the phone's time corrected by the server clock; no position. */
    @Serializable
    @SerialName("SHIFT_PUNCH")
    data class ShiftPunch(
        override val opId: String,
        val kind: String,
        val at: String,
    ) : SyncOpDto

    /** „Ho letto“ on the information before the first punch (server inv. 91). */
    @Serializable
    @SerialName("HOURS_INFO_ACK")
    data class HoursInfoAck(
        override val opId: String,
        val version: String,
        /** The revision of the text this app showed (`HoursInfoText.REV`); an older one is refused (server inv. 93). */
        val textRev: Int,
    ) : SyncOpDto

    @Serializable
    @SerialName("MONTH_CONFIRM")
    data class MonthConfirm(
        override val opId: String,
        val month: String,
        val version: Int,
        val otherEmployer: Boolean,
        /** Only with otherEmployer true: the hours for other employers, per week (art. 4 c. 4 D.Lgs. 234/2007). */
        val otherWeeks: List<OtherWeekDto>? = null,
    ) : SyncOpDto

    @Serializable
    @SerialName("MONTH_DISPUTE")
    data class MonthDispute(
        override val opId: String,
        val month: String,
        val version: Int,
        val note: String,
    ) : SyncOpDto

    /** Leave asked for (server inv. 92): FERIE, PERMESSO or EX_FESTIVITA; [minutes] only for part of one day. */
    @Serializable
    @SerialName("ABSENCE_REQUEST")
    data class AbsenceRequest(
        override val opId: String,
        val kind: String,
        val fromDate: String,
        val toDate: String,
        val minutes: Int? = null,
    ) : SyncOpDto

    /** Sickness or injury told to the office: the days and, if given, the certificate number — never a diagnosis. */
    @Serializable
    @SerialName("MALATTIA_NOTICE")
    data class MalattiaNotice(
        override val opId: String,
        val kind: String,
        val fromDate: String,
        val toDate: String,
        val protocol: String? = null,
    ) : SyncOpDto

    /** The driver withdraws an own request the office has not decided yet. */
    @Serializable
    @SerialName("ABSENCE_CANCEL")
    data class AbsenceCancel(
        override val opId: String,
        val absenceId: String,
    ) : SyncOpDto
}

@Serializable data class OtherWeekDto(val monday: String, val minutes: Int)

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
