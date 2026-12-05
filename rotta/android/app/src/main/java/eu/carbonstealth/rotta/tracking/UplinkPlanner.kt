package eu.carbonstealth.rotta.tracking

/**
 * Pure decision of the next thing to send from the tracking queue (android/SPEC inv. 17–19). The queue is
 * ordered by `seq`; a command leaves only after the positions recorded before it.
 */
object UplinkPlanner {
    const val MAX_BATCH = 500
    const val MAX_AGE_MS = 48 * 3_600_000L

    sealed interface Step {
        data class Start(val item: QueueItem) : Step
        data class Positions(val sessionId: String, val items: List<QueueItem>) : Step
        data class Command(val sessionId: String, val item: QueueItem) : Step
        /** Entries that can never be accepted: removed without a request. */
        data class Drop(val items: List<QueueItem>) : Step
    }

    fun next(queue: List<QueueItem>, serverSessions: Map<String, String>, now: Long): Step? {
        val head = queue.firstOrNull() ?: return null
        if (head.kind == QueueKind.START) return Step.Start(head)
        val sessionId = serverSessions[head.localSession] ?: return Step.Drop(listOf(head))
        if (head.kind != QueueKind.POSITION) return Step.Command(sessionId, head)
        val run = queue.asSequence()
            .takeWhile { it.kind == QueueKind.POSITION && it.localSession == head.localSession }
            .take(MAX_BATCH)
            .toList()
        val stale = run.takeWhile { now - it.recordedAt > MAX_AGE_MS }
        if (stale.isNotEmpty()) return Step.Drop(stale)
        return Step.Positions(sessionId, run.filter { now - it.recordedAt <= MAX_AGE_MS })
    }
}
