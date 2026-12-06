package eu.carbonstealth.rotta.net

import kotlinx.serialization.Serializable

/** The JSON of GET /api/driver/v1/tracking/me (server src/http/routes/driver-privacy.ts): the rules and the session. */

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
    /**
     * Server inv. 107: the estimated arrival and the arrival close to a stop, from the accepted positions. null = an
     * older server: the app says nothing about them.
     */
    val etaFromPositions: Boolean? = null,
    val arrivalDetection: Boolean? = null,
    val arrivalRadiusM: Int? = null,
    val positionUseClause: String? = null,
    /** Server inv. 86: „Letta“ is on (with the notice date) or off (null) — STOP_READ goes out only when on. */
    val readReceipts: ReadReceiptsDto? = null,
    /**
     * Server inv. 109: whether the company reads the truck's positions from its telematics provider. null = an older
     * server: the app says nothing. [telematics] is the provider, present only when the reading can really happen
     * (flag, module and account); the flag alone says nothing to the driver.
     */
    val telematicsPositions: Boolean? = null,
    val telematicsClause: String? = null,
    val telematics: TelematicsDto? = null,
)

/** The telematics provider the company reads from (server inv. 109): `WEBFLEET` or `GEOTAB`. */
@Serializable data class TelematicsDto(val provider: String)

@Serializable data class ReadReceiptsDto(val noticeDate: String)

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
    /** False when the server holds no push id for this device (server inv. 87); older servers send nothing. */
    val pushRegistered: Boolean? = null,
)
