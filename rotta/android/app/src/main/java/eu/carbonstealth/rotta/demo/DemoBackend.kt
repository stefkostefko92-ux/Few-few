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
import eu.carbonstealth.rotta.net.PositionsBody
import eu.carbonstealth.rotta.net.PositionsResponse
import eu.carbonstealth.rotta.net.RottaJson
import eu.carbonstealth.rotta.net.SessionRef
import eu.carbonstealth.rotta.net.SessionStateDto
import eu.carbonstealth.rotta.net.StartBody
import eu.carbonstealth.rotta.net.StartResponse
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
    private val ops = DemoOps({ state }, ::save, now)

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
        "GET trips" -> ok(req, TripsResponse.serializer(), TripsResponse(listOf(DemoData.trip(today(), zone, state), DemoData.tomorrow(today(), zone, state))))
        "POST sync" -> ok(req, SyncResponse.serializer(), SyncResponse(parse(SyncBody.serializer(), body).ops.map(ops::apply)))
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
