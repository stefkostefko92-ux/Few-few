package eu.carbonstealth.rotta.net

import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/** The HTTP contract with server src/http/routes/driver.ts (android/SPEC inv. 1–4, 8, 19a). */
class DriverApiTest {
    private val s = TestServer()

    @After fun close() = s.close()

    private val pair = """{"accessToken":"A1","refreshToken":"R1","deviceId":"d"}"""

    @Test fun `a 401 refreshes once and the call is retried with the new token`() = runTest {
        s.on("POST /token/refresh", json(200, pair), json(200, """{"accessToken":"A2","refreshToken":"R2","deviceId":"d"}"""))
        s.on("GET /trips", json(401, """{"error":"UNAUTHORIZED"}"""), json(200, """{"trips":[]}"""))
        val vault = MemoryVault()
        val api = s.api(vault)
        val r = api.trips()
        assertTrue(r is ApiResult.Ok)
        assertEquals(listOf("Bearer A1", "Bearer A2"), s.sent("GET /trips").map { it.headers["Authorization"] })
        assertEquals(2, s.sent("POST /token/refresh").size)
        assertEquals("R2", vault.token)
    }

    @Test fun `refresh answered 401 means revoked the token is dropped and the callback runs`() = runTest {
        s.on("POST /token/refresh", json(401, """{"error":"INVALID_TOKEN"}"""))
        val vault = MemoryVault()
        var revoked = false
        val api = s.api(vault) { revoked = true }
        assertEquals(ApiResult.Unauthorized, api.trips())
        assertTrue(revoked)
        assertEquals(null, vault.token)
    }

    @Test fun `a server error on refresh keeps the token for later`() = runTest {
        s.on("POST /token/refresh", json(503, "{}"))
        val vault = MemoryVault()
        assertEquals(ApiResult.Offline, s.api(vault).trips())
        assertEquals("R0", vault.token)
    }

    @Test fun `sync ops carry their type and omit absent fields (server strictObject)`() = runTest {
        s.on("POST /token/refresh", json(200, pair))
        s.on("POST /sync", json(200, """{"results":[]}"""))
        val api = s.api(MemoryVault())
        api.sync(listOf(SyncOpDto.StopComplete("op-1", "stop-1", "2026-12-02T07:00:00Z", "DONE", null, null)))
        val body = Json.parseToJsonElement(s.sent("POST /sync").single().body!!.utf8()).jsonObject
        val op = body.getValue("ops").jsonArray.single().jsonObject
        assertEquals("STOP_COMPLETE", op.getValue("type").jsonPrimitive.content)
        assertEquals(setOf("type", "opId", "stopId", "completedAt", "outcomeCode"), op.keys)
    }

    @Test fun `positions carry the session id and no speed`() = runTest {
        s.on("POST /token/refresh", json(200, pair))
        s.on("POST /positions", json(200, """{"accepted":1,"rejected":[]}"""))
        s.api(MemoryVault()).positions("S1", listOf(SampleDto("2026-12-02T07:00:00Z", 44.4949, 11.3426, 10)))
        val body = s.sent("POST /positions").single().body!!.utf8()
        assertTrue(body.contains("\"sessionId\":\"S1\""))
        assertFalse(body.contains("speed"))
    }

    @Test fun `the Date header sets the server clock`() = runTest {
        val serverTime = Instant.now().plusSeconds(600)
        val date = DateTimeFormatter.RFC_1123_DATE_TIME.format(serverTime.atOffset(ZoneOffset.UTC))
        s.on("POST /activate", MockResponse.Builder().code(401).setHeader("Date", date).body("""{"error":"INVALID_CODE"}""").build())
        val clock = ServerClock()
        val api = s.api(MemoryVault(), clock)
        val r = api.activate("x", null)
        assertEquals(ApiResult.Failure(401, "INVALID_CODE"), r)
        assertTrue("offset ${clock.offsetMs}", clock.offsetMs in 595_000L..605_000L)
        assertTrue(clock.isWrong)
    }

    @Test fun `no network is Offline, not an exception`() = runTest {
        val api = s.api(MemoryVault())
        s.close()
        assertEquals(ApiResult.Offline, api.activate("x", null))
    }
}
