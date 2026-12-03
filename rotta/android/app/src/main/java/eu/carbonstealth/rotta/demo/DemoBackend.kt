package eu.carbonstealth.rotta.demo

import eu.carbonstealth.rotta.net.AppLatestResponse
import eu.carbonstealth.rotta.net.TripHistoryResponse
import eu.carbonstealth.rotta.net.DeliveriesResponse
import eu.carbonstealth.rotta.net.RouteDto
import eu.carbonstealth.rotta.net.RouteBody
import eu.carbonstealth.rotta.net.ChecklistResponse
import eu.carbonstealth.rotta.net.CompanyBrandDto
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.HistoryPositionDto
import eu.carbonstealth.rotta.net.ChatMessageDto
import eu.carbonstealth.rotta.net.ChatResponse
import eu.carbonstealth.rotta.net.HistoryResponse
import eu.carbonstealth.rotta.net.OpResultDto
import eu.carbonstealth.rotta.net.PositionsBody
import eu.carbonstealth.rotta.net.PositionsResponse
import eu.carbonstealth.rotta.net.RottaJson
import eu.carbonstealth.rotta.net.SessionRef
import eu.carbonstealth.rotta.net.SessionStateDto
import eu.carbonstealth.rotta.net.StartBody
import eu.carbonstealth.rotta.net.StartResponse
import eu.carbonstealth.rotta.net.StopStateDto
import eu.carbonstealth.rotta.net.SyncBody
import eu.carbonstealth.rotta.net.SyncOpDto
import eu.carbonstealth.rotta.net.SyncResponse
import eu.carbonstealth.rotta.net.TokenPair
import eu.carbonstealth.rotta.net.TrackingMeResponse
import eu.carbonstealth.rotta.net.TripsResponse
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.UUID

/**
 * A driver API that lives inside the phone, for showing the app without a server. It answers the same routes and
 * JSON as server src/http/routes/driver.ts, so the demo runs through the real app code (outbox, sync, tracking,
 * proofs). Nothing leaves the phone: requests are answered before any connection is opened.
 */
class DemoBackend(
    private val file: File,
    private val enabled: () -> Boolean,
    private val zone: ZoneId = ZoneId.systemDefault(),
    private val now: () -> Long = System::currentTimeMillis,
) : Interceptor {
    private val lock = Any()
    private var state: DemoState = load()

    override fun intercept(chain: Interceptor.Chain): Response {
        if (!enabled()) return chain.proceed(chain.request())
        val req = chain.request()
        val path = req.url.encodedPath.substringAfter("/api/driver/v1/")
        val body = req.body?.let { b -> Buffer().also { b.writeTo(it) }.readUtf8() }.orEmpty()
        return try {
            synchronized(lock) {
                rollDay()
                route(req, "${req.method} $path", body)
            }
        } catch (_: SerializationException) {
            reply(req, 400, """{"error":"VALIDATION"}""")
        } catch (_: IllegalArgumentException) {
            reply(req, 400, """{"error":"VALIDATION"}""")
        }
    }

    fun reset() = synchronized(lock) {
        state = DemoState(day = today().toString())
        file.delete()
    }

    private fun route(req: Request, key: String, body: String): Response = when (key) {
        "POST token/refresh" -> ok(req, TokenPair.serializer(), TokenPair("demo-access-${UUID.randomUUID()}", "demo-refresh-${UUID.randomUUID()}", DEVICE))
        "GET trips" -> ok(req, TripsResponse.serializer(), TripsResponse(listOf(DemoData.trip(today(), zone, state))))
        "POST sync" -> ok(req, SyncResponse.serializer(), SyncResponse(parse(SyncBody.serializer(), body).ops.map(::apply)))
        "POST tracking/start" -> {
            parse(StartBody.serializer(), body)
            val id = state.sessionId ?: UUID.randomUUID().toString()
            save(state.copy(started = true, sessionId = id, onBreak = false))
            ok(req, StartResponse.serializer(), StartResponse(id, Times.format(now())))
        }
        "POST tracking/break", "POST tracking/resume", "POST tracking/stop" -> command(req, key.substringAfterLast('/'), body)
        "POST positions" -> positions(req, body)
        "GET tracking/me" -> ok(
            req,
            TrackingMeResponse.serializer(),
            TrackingMeResponse(
                DemoData.profile,
                SessionStateDto(open = state.sessionId != null, tripId = DemoData.TRIP_ID.takeIf { state.sessionId != null }, onBreak = state.onBreak),
                CompanyBrandDto(DemoData.COMPANY, DemoData.BRAND_COLOR),
            ),
        )
        "GET chat" -> chat(req)
        "GET checklist" -> ok(req, ChecklistResponse.serializer(), ChecklistResponse(DemoData.CHECKLIST))
        "GET app/latest" -> ok(req, AppLatestResponse.serializer(), AppLatestResponse(null))
        "GET trip-history" -> ok(req, TripHistoryResponse.serializer(), TripHistoryResponse(listOf(DemoData.history(DemoData.trip(today(), zone, state)))))
        "GET deliveries" -> ok(
            req,
            DeliveriesResponse.serializer(),
            DemoData.deliveries(DemoData.trip(today(), zone, state), req.url.queryParameter("month").orEmpty(), today()),
        )
        "POST route" -> {
            val where = parse(RouteBody.serializer(), body)
            val to = DemoData.coordsOf(where.stopId)
            if (to == null) {
                reply(req, 404, """{"error":"NOT_FOUND"}""")
            } else {
                val (m, s) = DemoData.estimate(where.lat, where.lng, to.first, to.second)
                ok(req, RouteDto.serializer(), RouteDto(m, s))
            }
        }
        "GET tracking/history" -> ok(req, HistoryResponse.serializer(), HistoryResponse(state.positions.asReversed()))
        "POST attachments" -> reply(req, 201, """{"id":"${UUID.randomUUID()}"}""")
        "POST logout" -> {
            reset()
            reply(req, 200, """{"ok":true}""")
        }
        "POST activate" -> reply(req, 401, """{"error":"INVALID_CODE"}""")
        else -> reply(req, 404, """{"error":"NOT_FOUND"}""")
    }

    /** First closing wins, a retried op gets its first answer: the rules of server src/services/sync.ts. */
    private fun apply(op: SyncOpDto): OpResultDto {
        if (op is SyncOpDto.ChatSend) return chatSend(op)
        if (op is SyncOpDto.Odometer) {
            if (state.applied[op.opId] == null) {
                val status = if (op.kind in state.odometer) "CONFLICT" else "APPLIED"
                save(
                    state.copy(
                        odometer = if (status == "APPLIED") state.odometer + (op.kind to op.km) else state.odometer,
                        applied = state.applied + (op.opId to status),
                    ),
                )
            }
            return OpResultDto(op.opId, state.applied[op.opId] ?: "APPLIED")
        }
        if (op is SyncOpDto.ChecklistSubmit) {
            if (state.applied[op.opId] == null) {
                val status = if (state.checklistAt != null) "CONFLICT" else "APPLIED"
                save(
                    if (status == "APPLIED") {
                        state.copy(checklistAt = op.submittedAt, checklistIssues = op.answers.count { !it.ok }, applied = state.applied + (op.opId to status))
                    } else {
                        state.copy(applied = state.applied + (op.opId to status))
                    },
                )
            }
            return OpResultDto(op.opId, state.applied[op.opId] ?: "APPLIED")
        }
        state.applied[op.opId]?.let { return result(op, it) }
        val known = (1..7).any { DemoData.stopId(it) == stopOf(op) }
        val status = when {
            !known -> "NOT_FOUND"
            op is SyncOpDto.ParcelScan -> {
                val sid = op.stopId
                val scans = state.scanned[sid].orEmpty().toMutableMap()
                scans.putIfAbsent(op.barcode, op.scannedAt)
                save(state.copy(scanned = state.scanned + (sid to scans)))
                "APPLIED"
            }
            state.status[stopOf(op)] != null -> "CONFLICT"
            op is SyncOpDto.StopDelay -> {
                val at = Times.parse(op.reportedAt) ?: 0L
                val eta = Times.format(at + op.minutes * 60_000L)
                save(state.copy(delays = state.delays + (op.stopId to eta)))
                "APPLIED"
            }
            op is SyncOpDto.StopComplete -> {
                save(
                    state.copy(
                        status = state.status + (op.stopId to "DONE"),
                        outcome = state.outcome + (op.stopId to (op.outcomeCode ?: "DONE")),
                        collected = op.collectedCents?.let { state.collected + (op.stopId to it) } ?: state.collected,
                    ),
                )
                "APPLIED"
            }
            op is SyncOpDto.StopFail -> {
                save(state.copy(status = state.status + (op.stopId to "FAILED"), outcome = state.outcome + (op.stopId to op.outcomeCode)))
                "APPLIED"
            }
            else -> "NOT_FOUND"
        }
        save(state.copy(applied = state.applied + (op.opId to status)))
        return result(op, status)
    }

    private fun result(op: SyncOpDto, status: String): OpResultDto {
        val sid = stopOf(op)
        val stop = if (status == "NOT_FOUND") null else StopStateDto(sid, state.status[sid] ?: "PENDING", 1, null, state.outcome[sid])
        return OpResultDto(op.opId, status, stop)
    }

    private fun stopOf(op: SyncOpDto): String = when (op) {
        is SyncOpDto.StopComplete -> op.stopId
        is SyncOpDto.StopFail -> op.stopId
        is SyncOpDto.ParcelScan -> op.stopId
        is SyncOpDto.StopDelay -> op.stopId
        is SyncOpDto.ChecklistSubmit -> ""
        is SyncOpDto.Odometer -> ""
        is SyncOpDto.ChatSend -> ""
    }

    /** The driver's message, kept like the server keeps it; a retry gets the same id (server inv. 53). */
    private fun chatSend(op: SyncOpDto.ChatSend): OpResultDto {
        val known = state.chatIds[op.opId]
        if (known != null) return OpResultDto(op.opId, "APPLIED", messageId = known)
        val id = UUID.randomUUID().toString()
        save(
            state.copy(
                chat = state.chat + ChatMessageDto(id, op.body, fromDriver = true, createdAt = Times.format(now())),
                chatIds = state.chatIds + (op.opId to id),
            ),
        )
        return OpResultDto(op.opId, "APPLIED", messageId = id)
    }

    private fun chat(req: Request): Response {
        if (!state.chatGreeted) {
            val hello = ChatMessageDto(UUID.randomUUID().toString(), DemoData.OFFICE_GREETING, fromDriver = false, createdAt = Times.format(now()))
            save(state.copy(chat = state.chat + hello, chatGreeted = true))
        }
        val after = req.url.queryParameter("after")?.let { Times.parse(it) }
        val list = state.chat.filter { after == null || (Times.parse(it.createdAt) ?: 0L) > after }
        return ok(req, ChatResponse.serializer(), ChatResponse(list))
    }

    private fun command(req: Request, command: String, body: String): Response {
        val ref = parse(SessionRef.serializer(), body)
        if (ref.sessionId != state.sessionId) return reply(req, 409, """{"error":"NO_SESSION"}""")
        save(
            when (command) {
                "break" -> state.copy(onBreak = true)
                "resume" -> state.copy(onBreak = false)
                else -> state.copy(sessionId = null, onBreak = false)
            },
        )
        return reply(req, 200, """{"ok":true,"at":"${Times.format(now())}"}""")
    }

    private fun positions(req: Request, body: String): Response {
        val b = parse(PositionsBody.serializer(), body)
        if (b.sessionId != state.sessionId) return reply(req, 409, """{"error":"NO_SESSION"}""")
        val purge = Times.format(now() + DemoData.profile.retentionDays * 86_400_000L)
        val added = b.samples.map { HistoryPositionDto(it.recordedAt, it.lat, it.lng, it.accuracyM, DemoData.TRIP_ID, purge) }
        save(state.copy(positions = (state.positions + added).takeLast(MAX_POSITIONS)))
        return ok(req, PositionsResponse.serializer(), PositionsResponse(accepted = added.size))
    }

    /** A new day starts a fresh demo trip. */
    private fun rollDay() {
        val day = today().toString()
        if (state.day != day) save(DemoState(day = day))
    }

    private fun today(): LocalDate = Instant.ofEpochMilli(now()).atZone(zone).toLocalDate()

    private fun <T> parse(serializer: KSerializer<T>, body: String): T = RottaJson.decodeFromString(serializer, body)

    private fun <T> ok(req: Request, serializer: KSerializer<T>, value: T): Response =
        reply(req, 200, RottaJson.encodeToString(serializer, value))

    private fun reply(req: Request, code: Int, json: String): Response = Response.Builder()
        .request(req)
        .protocol(Protocol.HTTP_1_1)
        .code(code)
        .message(if (code < 400) "OK" else "Error")
        .header("Date", HTTP_DATE.format(Instant.ofEpochMilli(now()).atOffset(ZoneOffset.UTC)))
        .body(json.toResponseBody(JSON))
        .build()

    private fun save(next: DemoState) {
        state = next
        try {
            file.writeText(RottaJson.encodeToString(DemoState.serializer(), next))
        } catch (_: IOException) {
            // The demo keeps working in memory; only a restart would lose its progress.
        }
    }

    private fun load(): DemoState = try {
        if (file.exists()) RottaJson.decodeFromString(DemoState.serializer(), file.readText()) else DemoState()
    } catch (_: IOException) {
        DemoState()
    } catch (_: SerializationException) {
        DemoState()
    } catch (_: IllegalArgumentException) {
        DemoState()
    }

    companion object {
        const val DEVICE = "demo-device"
        private const val MAX_POSITIONS = 5_000
        private val JSON = "application/json".toMediaType()
        private val HTTP_DATE: DateTimeFormatter = DateTimeFormatter.RFC_1123_DATE_TIME
    }
}
