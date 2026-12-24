package eu.carbonstealth.rotta.net

import okio.sink
import okio.buffer
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import java.io.File
import eu.carbonstealth.rotta.core.ServerClock
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

val RottaJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
}

/** Unauthenticated HTTP: execution, the server clock and error decoding. Logs nothing (android/SPEC inv. 28). */
class HttpCore(
    val baseUrl: HttpUrl,
    private val client: OkHttpClient,
    private val clock: ServerClock,
) {
    fun url(path: String, query: Map<String, String> = emptyMap()): HttpUrl {
        val b = baseUrl.newBuilder().addPathSegments("api/driver/v1").addPathSegments(path)
        query.forEach { (k, v) -> b.addQueryParameter(k, v) }
        return b.build()
    }

    suspend fun <T> execute(request: Request, decode: (String) -> T): ApiResult<T> = execute(client, request, decode)

    /**
     * A photo on a slow mobile uplink: several megabytes may take longer than the 90 s of a normal call. With the
     * normal timeout the upload was cut and started again from zero on every round.
     */
    private val uploads: OkHttpClient by lazy {
        client.newBuilder().callTimeout(5, TimeUnit.MINUTES).writeTimeout(120, TimeUnit.SECONDS).build()
    }

    suspend fun <T> executeUpload(request: Request, decode: (String) -> T): ApiResult<T> = execute(uploads, request, decode)

    private suspend fun <T> execute(http: OkHttpClient, request: Request, decode: (String) -> T): ApiResult<T> {
        val sentAt = System.currentTimeMillis()
        val response = try {
            http.newCall(request).await()
        } catch (_: IOException) {
            return ApiResult.Offline
        }
        return response.use { r ->
            r.headers.getDate("Date")?.let { clock.observe(it.time, sentAt, System.currentTimeMillis()) }
            val body = try {
                r.body.string()
            } catch (_: IOException) {
                return@use ApiResult.Offline
            }
            if (!r.isSuccessful) return@use ApiResult.Failure(r.code, errorCode(body))
            try {
                ApiResult.Ok(decode(body))
            } catch (_: SerializationException) {
                ApiResult.Failure(r.code, "BAD_RESPONSE")
            } catch (_: IllegalArgumentException) {
                ApiResult.Failure(r.code, "BAD_RESPONSE")
            }
        }
    }

    /** Long transfers (the app's APK): the normal call timeout would cut a slow mobile download. */
    private val downloads: OkHttpClient by lazy {
        client.newBuilder().callTimeout(15, TimeUnit.MINUTES).readTimeout(60, TimeUnit.SECONDS).build()
    }

    /** Streams the body into [to]; on any failure the partial file is deleted. */
    suspend fun download(request: Request, to: File): ApiResult<Unit> {
        val response = try {
            downloads.newCall(request).await()
        } catch (_: IOException) {
            return ApiResult.Offline
        }
        return response.use { r ->
            if (!r.isSuccessful) return@use ApiResult.Failure(r.code, null)
            try {
                withContext(Dispatchers.IO) { to.sink().buffer().use { it.writeAll(r.body.source()) } }
                ApiResult.Ok(Unit)
            } catch (_: IOException) {
                to.delete()
                ApiResult.Offline
            }
        }
    }

    /** A long-lived stream (server-sent events): no call timeout; a connection silent for 70 s is dropped. */
    private val streams: OkHttpClient by lazy {
        client.newBuilder().callTimeout(0, TimeUnit.SECONDS).readTimeout(70, TimeUnit.SECONDS).build()
    }

    /** The open response, for the caller to read and close; any other status is read and closed here. */
    suspend fun stream(request: Request): ApiResult<Response> {
        val sentAt = System.currentTimeMillis()
        val response = try {
            streams.newCall(request).await()
        } catch (_: IOException) {
            return ApiResult.Offline
        }
        response.headers.getDate("Date")?.let { clock.observe(it.time, sentAt, System.currentTimeMillis()) }
        if (response.isSuccessful) return ApiResult.Ok(response)
        return response.use { r ->
            val body = try {
                r.body.string()
            } catch (_: IOException) {
                ""
            }
            ApiResult.Failure(r.code, errorCode(body))
        }
    }

    private fun errorCode(body: String): String? = try {
        RottaJson.decodeFromString(ErrorBody.serializer(), body).error
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    companion object {
        /** [interceptors] run before any connection: the demo backend answers there (demo/DemoBackend.kt). */
        fun client(interceptors: List<Interceptor> = emptyList()): OkHttpClient = OkHttpClient.Builder()
            .apply { interceptors.forEach(::addInterceptor) }
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .callTimeout(90, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(
        object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(e)
            }

            override fun onResponse(call: Call, response: Response) {
                cont.resume(response) { _, value, _ -> value.close() }
            }
        },
    )
    cont.invokeOnCancellation { cancel() }
}
