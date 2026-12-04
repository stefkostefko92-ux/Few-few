package eu.carbonstealth.rotta.sync

import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.MemoryVault
import eu.carbonstealth.rotta.net.TestServer
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mockwebserver3.MockResponse
import okhttp3.MediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.ForwardingSource
import okio.buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** The live channel to the server while the app is in front (android/SPEC inv. 44, server inv. 79). */
class LiveChannelTest {
    private val s = TestServer()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @After fun close() {
        scope.cancel()
        s.close()
    }

    private val pair = """{"accessToken":"A1","refreshToken":"R1","deviceId":"d"}"""

    private fun sse(events: Int): MockResponse = MockResponse.Builder()
        .code(200)
        .setHeader("Content-Type", "text/event-stream")
        .body("retry: 5000\n\n: ping\n\n" + "event: sync\ndata: {}\n\n".repeat(events))
        .build()

    private fun channel(signals: AtomicInteger, sleeps: MutableList<Long> = mutableListOf()): LiveChannel {
        val api = s.api(MemoryVault())
        return LiveChannel(open = { api.openEvents() }, onSignal = { signals.incrementAndGet() }, scope = scope, sleep = { sleeps += it })
    }

    @Test fun `every sync event is one signal, comments and other events are not`() {
        val signals = AtomicInteger()
        val body = Buffer().writeUtf8("retry: 5000\n\n: ping\n\nevent: sync\ndata: {}\n\nevent: other\ndata: {}\n\nevent: sync\ndata: {}\n\n")
        assertTrue(LiveChannel.parse(body) { signals.incrementAndGet() })
        assertEquals(2, signals.get())
    }

    @Test fun `an event without its closing blank line is not a signal`() {
        val signals = AtomicInteger()
        assertTrue(LiveChannel.parse(Buffer().writeUtf8("event: sync\ndata: {}\n")) { signals.incrementAndGet() })
        assertEquals(0, signals.get())
    }

    @Test fun `the wait between attempts grows from 1 s to at most 60 s`() {
        assertEquals(listOf(1_000L, 1_000L, 2_000L, 4_000L, 8_000L, 16_000L, 32_000L, 60_000L, 60_000L), (0..8).map(LiveChannel::backoffMs))
    }

    @Test fun `signals reach the phone, a reconnect pulls what was missed, a 404 ends the channel`() = runBlocking {
        s.on("POST /token/refresh", json(200, pair))
        s.on("GET /events", sse(2), sse(0), json(503, """{"error":"UNAVAILABLE"}"""), sse(1))
        s.always("GET /events", json(404, """{"error":"NOT_FOUND"}"""))
        val signals = AtomicInteger()
        val sleeps = mutableListOf<Long>()
        withTimeout(10_000) { channel(signals, sleeps).run() }
        // 2 on the first stream, 1 for the reconnect after the clean end, 1 for the reconnect after the 503, 1 on the last stream.
        assertEquals(5, signals.get())
        assertEquals(5, s.sent("GET /events").size)
        assertEquals(listOf(1_000L, 1_000L, 1_000L, 1_000L), sleeps)
        val first = s.sent("GET /events").first()
        assertEquals("Bearer A1", first.headers["Authorization"])
        assertEquals("text/event-stream", first.headers["Accept"])
    }

    @Test fun `a revoked device stops trying after one refresh`() = runBlocking {
        s.on("POST /token/refresh", json(200, pair), json(200, """{"accessToken":"A2","refreshToken":"R2","deviceId":"d"}"""))
        s.always("GET /events", json(401, """{"error":"UNAUTHORIZED"}"""))
        val signals = AtomicInteger()
        withTimeout(10_000) { channel(signals).run() }
        assertEquals(2, s.sent("GET /events").size)
        assertEquals(0, signals.get())
    }

    @Test fun `no network waits longer each time and keeps trying`() = runBlocking {
        val sleeps = mutableListOf<Long>()
        var attempts = 0
        val channel = LiveChannel(
            open = {
                attempts++
                if (attempts > 4) throw StopTest()
                eu.carbonstealth.rotta.net.ApiResult.Offline
            },
            onSignal = {},
            scope = scope,
            sleep = { sleeps += it },
        )
        try {
            channel.run()
        } catch (_: StopTest) {
        }
        assertEquals(listOf(1_000L, 2_000L, 4_000L, 8_000L), sleeps)
    }

    @Test fun `stop closes an open stream at once`() = runBlocking {
        s.on("POST /token/refresh", json(200, pair))
        // The first event arrives, then the stream stays open: one byte every 10 s.
        s.always(
            "GET /events",
            MockResponse.Builder().code(200).setHeader("Content-Type", "text/event-stream")
                .body("event: sync\ndata: {}\n\n" + ": ping\n\n".repeat(50))
                .throttleBody(22, 10, TimeUnit.SECONDS)
                .build(),
        )
        val first = CompletableDeferred<Unit>()
        val api = s.api(MemoryVault())
        val channel = LiveChannel(open = { api.openEvents() }, onSignal = { first.complete(Unit) }, scope = scope)
        channel.start()
        withTimeout(10_000) { first.await() }
        assertTrue(channel.running)
        channel.stop()
        withTimeout(3_000) { channel.join() }
        assertFalse(channel.running)
        assertEquals(1, s.sent("GET /events").size)
    }

    private class StopTest : RuntimeException()

    @Test fun `a close that throws under the read does not take the app down`() = runBlocking {
        // okio throws "Unbalanced enter/exit" when stop() closes the response while the read closes it too.
        var opened = 0
        val signals = AtomicInteger()
        val channel = LiveChannel(
            open = { if (opened++ == 0) ApiResult.Ok(throwingOnClose()) else ApiResult.Unauthorized },
            onSignal = { signals.incrementAndGet() },
            scope = scope,
            sleep = {},
        )
        withTimeout(5_000) { channel.run() }
        assertEquals(1, signals.get())
    }

    private fun throwingOnClose(): Response {
        val body = object : ResponseBody() {
            private val source = object : ForwardingSource(Buffer().writeUtf8("event: sync\ndata: {}\n\n")) {
                override fun close() = throw IllegalStateException("Unbalanced enter/exit")
            }.buffer()
            override fun contentType(): MediaType? = null
            override fun contentLength(): Long = -1
            override fun source(): BufferedSource = source
        }
        return Response.Builder()
            .request(Request.Builder().url("http://127.0.0.1/api/driver/v1/events").build())
            .protocol(Protocol.HTTP_1_1)
            .code(200)
            .message("OK")
            .body(body)
            .build()
    }
}
