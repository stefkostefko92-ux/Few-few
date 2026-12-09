package eu.carbonstealth.rotta.sync

import eu.carbonstealth.rotta.net.ApiResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import okhttp3.Response
import okio.BufferedSource
import java.io.IOException
import kotlin.coroutines.coroutineContext

/**
 * The live channel while the app is in front (android/SPEC inv. 44, server inv. 79): a server-sent event stream
 * that carries only "sync". Each signal runs [onSignal] (a sync round); the data still comes through the normal
 * API. A dropped stream reconnects after 1, 2, 4 … up to 60 s, and every reconnect runs [onSignal] once, because a
 * change may have happened while it was down. 401 after a refresh and any other 4xx (except 408 and 429) end it:
 * a revoked device or a server without the stream is not asked again until the next [start].
 */
class LiveChannel(
    private val open: suspend () -> ApiResult<Response>,
    private val onSignal: () -> Unit,
    private val scope: CoroutineScope,
    private val sleep: suspend (Long) -> Unit = { delay(it) },
) {
    private val lock = Any()
    private var job: Job? = null

    val running: Boolean get() = synchronized(lock) { job?.isActive == true }

    /** Idempotent: a second start while the channel runs changes nothing. */
    fun start() {
        synchronized(lock) {
            if (job?.isActive == true) return
            job = scope.launch { run() }
        }
    }

    /** Closes the stream at once (the response is closed, which unblocks the read). */
    fun stop() {
        synchronized(lock) {
            job?.cancel()
            job = null
        }
    }

    internal suspend fun join() {
        val j = synchronized(lock) { job }
        j?.join()
    }

    internal suspend fun run() {
        var failures = 0
        var opened = false
        while (true) {
            coroutineContext.ensureActive()
            when (val r = open()) {
                is ApiResult.Ok -> {
                    if (opened) onSignal()
                    opened = true
                    failures = if (read(r.value)) 0 else failures + 1
                }
                ApiResult.Unauthorized -> return
                is ApiResult.Failure -> if (r.status in 400..499 && r.status != 408 && r.status != 429) return else failures++
                ApiResult.Offline -> failures++
            }
            sleep(backoffMs(failures))
        }
    }

    /** True when the server ended the stream; false when the connection broke or went silent. */
    private suspend fun read(response: Response): Boolean = coroutineScope {
        // A blocking socket read ignores cancellation: closing the response is what ends it.
        val closer = launch {
            try {
                awaitCancellation()
            } finally {
                closeQuietly(response)
            }
        }
        try {
            runInterruptible(Dispatchers.IO) { parse(response.body.source(), onSignal) }
        } finally {
            closer.cancel()
            closeQuietly(response)
        }
    }

    /**
     * Two closes can meet (stop() under a running read): okio then throws "Unbalanced enter/exit". The stream is gone
     * either way, and an exception here would end the coroutine as a failure — on a phone, a crash.
     */
    private fun closeQuietly(response: Response) {
        try {
            response.close()
        } catch (_: IllegalStateException) {
            Unit
        } catch (_: IOException) {
            Unit
        }
    }

    companion object {
        /** 1 s after a clean end or the first failure, then doubling, never above 60 s. */
        fun backoffMs(failures: Int): Long = if (failures <= 1) 1_000L else minOf(60_000L, 1_000L shl minOf(failures - 1, 6))

        /** Reads events until the end; "sync" followed by its blank line is one signal. False on a broken read. */
        internal fun parse(source: BufferedSource, onSignal: () -> Unit): Boolean = try {
            var event: String? = null
            var line = source.readUtf8Line()
            while (line != null) {
                when {
                    line.isEmpty() -> {
                        if (event == "sync") onSignal()
                        event = null
                    }
                    line.startsWith("event:") -> event = line.removePrefix("event:").trim()
                    // Comments (heartbeat), data, id and retry carry nothing the phone needs.
                    else -> Unit
                }
                line = source.readUtf8Line()
            }
            true
        } catch (_: IOException) {
            false
        } catch (_: IllegalStateException) {
            // The response was closed under the read (stop).
            false
        }
    }
}
