package eu.carbonstealth.rotta.net

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** The JSON of /api/driver/v1 (server src/http/routes/driver.ts). Unknown fields are ignored on read. */

@Serializable data class ActivateBody(val code: String, val label: String? = null)

@Serializable data class LoginBody(val email: String, val password: String, val label: String? = null)

@Serializable data class PasswordBody(val currentPassword: String, val newPassword: String)

@Serializable data class PushTokenBody(val token: String)

@Serializable data class RefreshBody(val refreshToken: String)

@Serializable data class TokenPair(val accessToken: String, val refreshToken: String, val deviceId: String)

@Serializable data class DriverDto(val id: String, val firstName: String, val lastName: String, val locale: String)

@Serializable data class CompanyDto(val id: String, val name: String)

@Serializable
data class ActivateResponse(
    val accessToken: String,
    val refreshToken: String,
    val deviceId: String,
    val driver: DriverDto,
    val company: CompanyDto,
)

/** `POST /login` (server SPEC inv. 41): the activation answer plus the temporary-password flag. */
@Serializable
data class LoginResponse(
    val accessToken: String,
    val refreshToken: String,
    val deviceId: String,
    val mustChangePassword: Boolean = false,
    val driver: DriverDto,
    val company: CompanyDto,
)

@Serializable data class PlateDto(val plate: String)

@Serializable data class ParcelDto(val barcode: String, val scannedAt: String? = null)

@Serializable data class CustomerDto(val name: String, val phone: String? = null)

@Serializable
data class StopDto(
    val id: String,
    val tripId: String,
    val seq: Int,
    val kind: String,
    val name: String,
    val address: String,
    val city: String? = null,
    val postalCode: String? = null,
    val province: String? = null,
    val country: String = "IT",
    val lat: Double? = null,
    val lng: Double? = null,
    val windowFrom: String? = null,
    val windowTo: String? = null,
    val requiredAt: String? = null,
    val notes: String? = null,
    val consigneeName: String? = null,
    val goodsDescription: String? = null,
    val packageCount: Int? = null,
    val grossWeightGrams: Int? = null,
    val expectedCents: Long? = null,
    val collectedCents: Long? = null,
    val status: String,
    val outcomeCode: String? = null,
    val completedAt: String? = null,
    val version: Int = 0,
    /** The arrival announced with the last delay signal (server inv. 57). */
    val delayEtaAt: String? = null,
    /** The planned leg from the previous stop (server inv. 59). */
    val legDistanceM: Int? = null,
    val legDurationS: Int? = null,
    val parcels: List<ParcelDto> = emptyList(),
    val customer: CustomerDto? = null,
)

@Serializable
data class TripDto(
    val id: String,
    val reference: String? = null,
    val date: String,
    val status: String,
    val notes: String? = null,
    val version: Int = 0,
    val vehicle: PlateDto? = null,
    val trailer: PlateDto? = null,
    val stops: List<StopDto> = emptyList(),
    /** The pre-trip check of this trip, once filled in (server inv. 58). */
    val checklist: ChecklistRunDto? = null,
    /** The odometer at the start and at the end (server inv. 60). */
    val odometerStartKm: Int? = null,
    val odometerEndKm: Int? = null,
)

/** One past trip of this driver (server inv. 60). */
@Serializable
data class HistoryTripDto(
    val id: String,
    val date: String,
    val reference: String? = null,
    val status: String,
    val plate: String? = null,
    val stops: HistoryStopsDto,
    val odometerStartKm: Int? = null,
    val odometerEndKm: Int? = null,
    val drivenKm: Int? = null,
    val routeKm: Double? = null,
    val checklistIssues: Int? = null,
)

@Serializable data class HistoryStopsDto(val done: Int, val failed: Int, val total: Int)

@Serializable data class TripHistoryResponse(val trips: List<HistoryTripDto>)

@Serializable data class ChecklistRunDto(val submittedAt: String, val issues: Int)

/** One finished delivery or failed stop of this driver in the month (server inv. 78). */
@Serializable
data class DeliveryRowDto(
    val stopId: String,
    val tripId: String,
    val reference: String? = null,
    val completedAt: String,
    val name: String,
    val city: String? = null,
    val outcomeCode: String? = null,
    /** Already counted by an office check. */
    val checked: Boolean = false,
)

@Serializable data class DeliveryCheckDto(val id: String, val checkedAt: String, val deliveries: Int)

/** The calendar month in Rome: the total, what the office has not checked yet, and the checks (server inv. 78). */
@Serializable
data class DeliveriesResponse(
    val month: String,
    val total: Int,
    val failedCount: Int,
    val pending: Int,
    val lastCheckAt: String? = null,
    val items: List<DeliveryRowDto> = emptyList(),
    val failed: List<DeliveryRowDto> = emptyList(),
    val checks: List<DeliveryCheckDto> = emptyList(),
    val truncated: Boolean = false,
)

@Serializable data class RouteBody(val stopId: String, val lat: Double, val lng: Double)

/** The app release on our server (server inv. 61). */
@Serializable
data class AppReleaseDto(val versionCode: Int, val versionName: String, val minSupported: Int, val sha256: String, val sizeBytes: Long)

@Serializable data class AppLatestResponse(val latest: AppReleaseDto? = null)

@Serializable data class RouteDto(val distanceM: Int, val durationS: Int)

/** The company's pre-trip check (server inv. 58). */
@Serializable
data class ChecklistTemplateDto(val id: String, val required: Boolean, val items: List<ChecklistItemDto>)

@Serializable data class ChecklistItemDto(val id: String, val seq: Int, val text: String, val critical: Boolean = false)

@Serializable data class ChecklistResponse(val template: ChecklistTemplateDto? = null)

@Serializable data class ChecklistAnswerDto(val itemId: String, val ok: Boolean, val note: String? = null)

@Serializable data class TripsResponse(val trips: List<TripDto>)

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
}

@Serializable data class SyncBody(val ops: List<SyncOpDto>)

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

@Serializable
data class ChatMessageDto(
    val id: String,
    val body: String,
    val fromDriver: Boolean,
    val createdAt: String,
    val readByOfficeAt: String? = null,
)

/** [cursor]: the server's own clock for the next `after` (server inv. 53); null from older servers and the demo. */
@Serializable data class ChatResponse(val messages: List<ChatMessageDto>, val cursor: String? = null)

@Serializable data class SyncResponse(val results: List<OpResultDto>)

@Serializable data class StartBody(val tripId: String)

@Serializable data class StartResponse(val sessionId: String, val startedAt: String)

@Serializable data class SessionRef(val sessionId: String)

/** Answer to break/resume/stop; `at` is the server time of a break or resume (server inv. 14). */
@Serializable data class CommandAck(val ok: Boolean = true, val at: String? = null)

@Serializable data class SampleDto(val recordedAt: String, val lat: Double, val lng: Double, val accuracyM: Int? = null)

@Serializable data class PositionsBody(val sessionId: String, val samples: List<SampleDto>)

@Serializable data class RejectedDto(val index: Int, val reason: String)

@Serializable data class PositionsResponse(val accepted: Int, val rejected: List<RejectedDto> = emptyList())

@Serializable
data class ProfileDto(
    val active: Boolean,
    val legalBasis: String? = null,
    val legalReference: String? = null,
    val legalDate: String? = null,
    val samplingSeconds: Int = 300,
    val samplingJustification: String? = null,
    val retentionDays: Int = 30,
    val maxSessionHours: Int = 14,
    val liveViewRoles: List<String> = emptyList(),
    /**
     * Server inv. 83: the route rules. null = a server (or a profile cached) from before them: the app then states
     * nothing about the route, the reasons or disciplinary use, instead of a "no" the server never said.
     */
    val routeView: Boolean? = null,
    val routeReconstruction: Boolean? = null,
    val accessPurposes: List<String>? = null,
    val disciplinaryUse: Boolean? = null,
)

@Serializable
data class SessionStateDto(
    val open: Boolean,
    val tripId: String? = null,
    val startedAt: String? = null,
    val onBreak: Boolean = false,
)

/** The company's mark (server inv. 62): `logo` is the SHA-256 of the file, null without one. */
@Serializable data class CompanyBrandDto(val name: String, val color: String? = null, val logo: String? = null)

/** The public details of the Android app in the owner's Firebase project (server inv. 63); not secrets. */
@Serializable
data class PushConfigDto(val appId: String, val apiKey: String, val projectId: String, val senderId: String)

@Serializable
data class TrackingMeResponse(
    val profile: ProfileDto,
    val session: SessionStateDto,
    val company: CompanyBrandDto? = null,
    val push: PushConfigDto? = null,
)

@Serializable
data class HistoryPositionDto(
    val recordedAt: String,
    val lat: Double,
    val lng: Double,
    val accuracyM: Int? = null,
    val tripId: String,
    val purgeAt: String,
)

@Serializable data class HistoryResponse(val positions: List<HistoryPositionDto>)

@Serializable data class AttachmentResponse(val id: String)

@Serializable data class ErrorBody(val error: String? = null)
