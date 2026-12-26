package eu.carbonstealth.rotta.net

import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** The driver API (server src/http/routes/driver.ts). Bearer token from [AuthSession]; one retry after 401. */
class DriverApi(private val http: HttpCore, private val json: Json = RottaJson) {
    lateinit var auth: AuthSession

    /** 403 PASSWORD_CHANGE_REQUIRED from any call: the change screen takes over (android/SPEC inv. 30). */
    var onPasswordChangeRequired: () -> Unit = {}

    private val jsonType = "application/json".toMediaType()
    private val userAgent = "Rotta-Android"

    private fun <T> body(serializer: KSerializer<T>, value: T): RequestBody =
        json.encodeToString(serializer, value).toRequestBody(jsonType)

    private fun <T> decoder(serializer: KSerializer<T>): (String) -> T = { json.decodeFromString(serializer, it) }

    private fun post(path: String, body: RequestBody, query: Map<String, String> = emptyMap()) =
        Request.Builder().url(http.url(path, query)).header("User-Agent", userAgent).post(body)

    private fun get(path: String, query: Map<String, String> = emptyMap()) =
        Request.Builder().url(http.url(path, query)).header("User-Agent", userAgent).get()

    private val empty: RequestBody get() = "{}".toRequestBody(jsonType)

    suspend fun activate(code: String, label: String?): ApiResult<ActivateResponse> =
        http.execute(
            post("activate", body(ActivateBody.serializer(), ActivateBody(code, label))).build(),
            decoder(ActivateResponse.serializer()),
        )

    suspend fun login(email: String, password: String, label: String?): ApiResult<LoginResponse> =
        http.execute(
            post("login", body(LoginBody.serializer(), LoginBody(email, password, label))).build(),
            decoder(LoginResponse.serializer()),
        )

    /** Always with the current password: a stolen access token alone cannot change it (server inv. 43). */
    suspend fun changePassword(current: String, new: String): ApiResult<Unit> =
        authed(post("password", body(PasswordBody.serializer(), PasswordBody(current, new)))) { }

    /** For [AuthSession]: 401 means revoked; anything else that is not a pair means "try again later". */
    suspend fun refreshTokens(refreshToken: String): RefreshResult {
        val request = post("token/refresh", body(RefreshBody.serializer(), RefreshBody(refreshToken))).build()
        return when (val r = http.execute(request, decoder(TokenPair.serializer()))) {
            is ApiResult.Ok -> RefreshResult.Ok(r.value.accessToken, r.value.refreshToken)
            is ApiResult.Failure ->
                if (r.status == 401) RefreshResult.Invalid else throw IOException("refresh failed: ${r.status}")
            ApiResult.Offline, ApiResult.Unauthorized -> throw IOException("refresh offline")
        }
    }

    suspend fun trips(): ApiResult<TripsResponse> = authed(get("trips"), decoder(TripsResponse.serializer()))

    /** Km and time from the phone to the stop; the position is in the body, never in the address (server inv. 59). */
    suspend fun route(stopId: String, lat: Double, lng: Double): ApiResult<RouteDto> =
        authed(post("route", body(RouteBody.serializer(), RouteBody(stopId, lat, lng))), decoder(RouteDto.serializer()))

    /** The app release on our server, or none (server inv. 61). */
    suspend fun appLatest(): ApiResult<AppLatestResponse> = authed(get("app/latest"), decoder(AppLatestResponse.serializer()))

    /** The release's APK into [to] — only from our server, only for an activated device (server inv. 61). */
    suspend fun downloadApk(to: java.io.File): ApiResult<Unit> = withAuth(get("app/apk")) { http.download(it, to) }

    /** The company's logo into [to] (server inv. 62); 404 without one. */
    suspend fun brandLogo(to: java.io.File): ApiResult<Unit> = withAuth(get("brand/logo")) { http.download(it, to) }

    /** This driver's trips of the last 90 days, with the km (server inv. 60). */
    suspend fun tripHistory(): ApiResult<TripHistoryResponse> = authed(get("trip-history"), decoder(TripHistoryResponse.serializer()))

    /** This driver's deliveries in [month] (YYYY-MM, Rome) and the counter the office resets (server inv. 78). */
    suspend fun deliveries(month: String): ApiResult<DeliveriesResponse> =
        authed(get("deliveries", mapOf("month" to month)), decoder(DeliveriesResponse.serializer()))

    /** The month's hours for the payroll (server inv. 91); 404 from an older server means "no such section". */
    suspend fun hours(month: String): ApiResult<HoursResponse> =
        authed(get("hours/$month"), decoder(HoursResponse.serializer()))

    /** The closed month's sheet into [to]; 409 NOT_CLOSED while the month is open. */
    suspend fun hoursPdf(month: String, to: java.io.File): ApiResult<Unit> = withAuth(get("hours/$month/pdf")) { http.download(it, to) }

    /** The live "sync" signal while the app is in front (server inv. 79); the caller reads and closes the body. */
    suspend fun openEvents(): ApiResult<Response> =
        withAuth(get("events").header("Accept", "text/event-stream")) { http.stream(it) }

    /** The company's pre-trip check, or none (server inv. 58). */
    suspend fun checklist(): ApiResult<ChecklistResponse> = authed(get("checklist"), decoder(ChecklistResponse.serializer()))

    /** The chat with the office since [after] (server inv. 53). */
    suspend fun chat(after: String?): ApiResult<ChatResponse> =
        authed(get("chat", after?.let { mapOf("after" to it) } ?: emptyMap()), decoder(ChatResponse.serializer()))

    /** Where the server sends the content-free "sync" signal (server inv. 54). */
    suspend fun pushToken(token: String): ApiResult<Unit> =
        authed(post("push-token", body(PushTokenBody.serializer(), PushTokenBody(token)))) { }

    suspend fun sync(ops: List<SyncOpDto>): ApiResult<SyncResponse> =
        authed(post("sync", body(SyncBody.serializer(), SyncBody(ops))), decoder(SyncResponse.serializer()))

    suspend fun startTracking(tripId: String): ApiResult<StartResponse> =
        authed(post("tracking/start", body(StartBody.serializer(), StartBody(tripId))), decoder(StartResponse.serializer()))

    suspend fun trackingCommand(command: String, sessionId: String): ApiResult<CommandAck> =
        authed(post("tracking/$command", body(SessionRef.serializer(), SessionRef(sessionId))), decoder(CommandAck.serializer()))

    suspend fun positions(sessionId: String, samples: List<SampleDto>): ApiResult<PositionsResponse> =
        authed(
            post("positions", body(PositionsBody.serializer(), PositionsBody(sessionId, samples))),
            decoder(PositionsResponse.serializer()),
        )

    suspend fun trackingMe(): ApiResult<TrackingMeResponse> =
        authed(get("tracking/me"), decoder(TrackingMeResponse.serializer()))

    suspend fun history(): ApiResult<HistoryResponse> = authed(get("tracking/history"), decoder(HistoryResponse.serializer()))

    /** [clientId] is the proof's own id: a repeated request (a retry after a cut connection) returns the same file. */
    suspend fun uploadImage(stopId: String, kind: String, bytes: ByteArray, mime: String, clientId: String): ApiResult<AttachmentResponse> =
        withAuth(post("attachments", bytes.toRequestBody(mime.toMediaType()), mapOf("stopId" to stopId, "kind" to kind, "clientId" to clientId))) {
            http.executeUpload(it, decoder(AttachmentResponse.serializer()))
        }

    suspend fun logout(): ApiResult<Unit> = authed(post("logout", empty)) { }

    private suspend fun <T> authed(request: Request.Builder, decode: (String) -> T): ApiResult<T> =
        withAuth(request) { http.execute(it, decode) }

    /** The access token, one refresh on 401, and the same rules for every call (JSON or a download). */
    private suspend fun <T> withAuth(request: Request.Builder, run: suspend (Request) -> ApiResult<T>): ApiResult<T> {
        val token = try {
            auth.accessToken()
        } catch (_: IOException) {
            return ApiResult.Offline
        } ?: return ApiResult.Unauthorized
        val first = watch(run(request.header("Authorization", "Bearer $token").build()))
        if (first !is ApiResult.Failure || first.status != 401) return first
        val fresh = try {
            auth.refreshAfter(token)
        } catch (_: IOException) {
            return ApiResult.Offline
        } ?: return ApiResult.Unauthorized
        val second = watch(run(request.header("Authorization", "Bearer $fresh").build()))
        return if (second is ApiResult.Failure && second.status == 401) ApiResult.Unauthorized else second
    }

    /**
     * The server waits for the temporary password to be changed: raise the flag and answer "later". Never a
     * Failure — the outbox, the proofs and the tracking queue would read a 4xx as "rejected" and drop work.
     */
    private fun <T> watch(r: ApiResult<T>): ApiResult<T> {
        if (r !is ApiResult.Failure || r.status != 403 || r.code != PASSWORD_CHANGE_REQUIRED) return r
        onPasswordChangeRequired()
        return ApiResult.Offline
    }

    private companion object {
        const val PASSWORD_CHANGE_REQUIRED = "PASSWORD_CHANGE_REQUIRED"
    }
}
