package eu.carbonstealth.rotta.demo

import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.ChatMessageDto
import eu.carbonstealth.rotta.net.OpResultDto
import eu.carbonstealth.rotta.net.StopStateDto
import eu.carbonstealth.rotta.net.SyncOpDto
import java.util.UUID

/** The demo server's answers to the driver's actions (POST /sync), kept apart from the routes in [DemoBackend]. */
internal class DemoOps(
    private val current: () -> DemoState,
    private val save: (DemoState) -> Unit,
    private val now: () -> Long,
) {
    private val state: DemoState get() = current()

    /** First closing wins, a retried op gets its first answer: the rules of server src/services/sync.ts. */
    fun apply(op: SyncOpDto): OpResultDto {
        if (op is SyncOpDto.ChatSend) return chatSend(op)
        if (op is SyncOpDto.StopRead) return read(op)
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
        val known = DemoData.knownStop(stopOf(op))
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

    /** „Letta“ as the server keeps it (server inv. 86): the version only, for an open stop, never lowered. */
    private fun read(op: SyncOpDto.StopRead): OpResultDto {
        if (!DemoData.knownStop(op.stopId)) return result(op, "NOT_FOUND")
        val open = state.status[op.stopId] == null
        if (open && (state.reads[op.stopId] ?: -1) < op.version) save(state.copy(reads = state.reads + (op.stopId to op.version)))
        return result(op, "APPLIED")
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
        is SyncOpDto.StopRead -> op.stopId
        is SyncOpDto.ChecklistSubmit -> ""
        is SyncOpDto.Odometer -> ""
        is SyncOpDto.ChatSend -> ""
        // The demo has no hours: its backend answers 404 to /hours, so none of these is ever queued (inv. 48).
        is SyncOpDto.ShiftPunch, is SyncOpDto.HoursInfoAck, is SyncOpDto.MonthConfirm, is SyncOpDto.MonthDispute,
        is SyncOpDto.AbsenceRequest, is SyncOpDto.MalattiaNotice, is SyncOpDto.AbsenceCancel -> ""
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
}
