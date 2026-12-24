package eu.carbonstealth.rotta.net

import eu.carbonstealth.rotta.core.ServerClock
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import java.util.concurrent.CopyOnWriteArrayList

/** A scripted driver API: answers by "METHOD /path" and records what the phone sent. */
class TestServer : AutoCloseable {
    val server = MockWebServer()
    val requests = CopyOnWriteArrayList<RecordedRequest>()
    private val routes = mutableMapOf<String, ArrayDeque<MockResponse>>()
    private val fallback = mutableMapOf<String, MockResponse>()

    init {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                requests += request
                val key = "${request.method} ${request.url.encodedPath.removePrefix("/api/driver/v1")}"
                return routes[key]?.removeFirstOrNull() ?: fallback[key] ?: json(404, """{"error":"NOT_FOUND"}""")
            }
        }
        server.start()
    }

    /** Queued answers are used once, in order; [always] answers every time after them. */
    fun on(key: String, vararg responses: MockResponse) {
        routes.getOrPut(key) { ArrayDeque() }.addAll(responses)
    }

    fun always(key: String, response: MockResponse) {
        fallback[key] = response
    }

    fun sent(key: String): List<RecordedRequest> =
        requests.filter { "${it.method} ${it.url.encodedPath.removePrefix("/api/driver/v1")}" == key }

    fun api(vault: RefreshTokenVault, clock: ServerClock = ServerClock(), onRevoked: suspend () -> Unit = {}): DriverApi {
        val api = DriverApi(HttpCore(server.url("/"), HttpCore.client(), clock))
        api.auth = AuthSession(vault, onRevoked) { api.refreshTokens(it) }
        return api
    }

    override fun close() = server.close()

    companion object {
        fun json(code: Int, body: String): MockResponse =
            MockResponse.Builder().code(code).setHeader("Content-Type", "application/json").body(body).build()
    }
}

class MemoryVault(var token: String? = "R0") : RefreshTokenVault {
    override fun load(): String? = token

    override fun save(token: String): Boolean {
        this.token = token
        return true
    }

    override fun clear() {
        token = null
    }
}
