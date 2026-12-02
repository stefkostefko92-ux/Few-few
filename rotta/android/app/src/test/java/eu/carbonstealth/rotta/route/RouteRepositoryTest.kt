package eu.carbonstealth.rotta.route

import eu.carbonstealth.rotta.data.Fixtures
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Km and time from the phone to the stop (android/SPEC inv. 39; server inv. 59). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class RouteRepositoryTest {
    private val f = Fixtures()
    private var now = 1_000_000L
    private val routes = RouteRepository(f.api) { now }

    @After fun close() = f.close()

    @Test fun `the position goes in the body, the answer is kept two minutes, then asked again`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("POST /route", json(200, """{"distanceM":41200,"durationS":2760}"""))
        assertEquals(RouteEstimate(41_200, 2_760, live = true), routes.live("S2", 44.40123, 11.61987))
        val sent = f.server.sent("POST /route").single()
        assertEquals(null, sent.url.queryParameter("lat"))
        val body = Json.parseToJsonElement(sent.body!!.utf8()).jsonObject
        assertEquals("S2", body.getValue("stopId").jsonPrimitive.content)
        assertEquals("44.40123", body.getValue("lat").jsonPrimitive.content)

        now += 60_000
        routes.live("S2", 44.41, 11.62)
        assertEquals("cached", 1, f.server.sent("POST /route").size)
        now += 90_000
        routes.live("S2", 44.42, 11.63)
        assertEquals(2, f.server.sent("POST /route").size)
    }

    @Test fun `without routing on the server, or without the stop's address, there is no live estimate`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("POST /route", json(409, """{"error":"ROUTING_OFF"}"""))
        assertNull(routes.live("S2", 44.4, 11.6))
    }
}
