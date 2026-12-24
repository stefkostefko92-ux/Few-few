package eu.carbonstealth.rotta.sync

/**
 * Sends queued operations in order and in batches (android/SPEC inv. 7–8). The server validates a whole batch
 * at once, so a 400 is bisected until the bad operation stands alone; the others still go through.
 */
object BatchSender {
    sealed interface Answer<out T> {
        data class Accepted<T>(val results: Map<T, String>) : Answer<T>
        data object BadRequest : Answer<Nothing>
        data object Retry : Answer<Nothing>
    }

    data class Outcome<T>(val results: Map<T, String>, val rejected: List<T>, val stoppedEarly: Boolean)

    suspend fun <T> send(ops: List<T>, maxBatch: Int, request: suspend (List<T>) -> Answer<T>): Outcome<T> {
        val results = LinkedHashMap<T, String>()
        val rejected = mutableListOf<T>()
        for (chunk in ops.chunked(maxBatch)) {
            if (!sendChunk(chunk, request, results, rejected)) return Outcome(results, rejected, stoppedEarly = true)
        }
        return Outcome(results, rejected, stoppedEarly = false)
    }

    /** False when the network or the server asks to stop: the caller retries later from the same place. */
    private suspend fun <T> sendChunk(
        chunk: List<T>,
        request: suspend (List<T>) -> Answer<T>,
        results: MutableMap<T, String>,
        rejected: MutableList<T>,
    ): Boolean = when (val answer = request(chunk)) {
        is Answer.Accepted -> {
            results.putAll(answer.results)
            true
        }
        Answer.Retry -> false
        Answer.BadRequest -> if (chunk.size == 1) {
            rejected += chunk
            true
        } else {
            val half = chunk.size / 2
            sendChunk(chunk.subList(0, half), request, results, rejected) &&
                sendChunk(chunk.subList(half, chunk.size), request, results, rejected)
        }
    }
}
