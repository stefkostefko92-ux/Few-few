package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.OpResultDto
import eu.carbonstealth.rotta.net.SyncOpDto
import eu.carbonstealth.rotta.sync.BatchSender
import eu.carbonstealth.rotta.sync.BatchSender.Answer
import kotlinx.coroutines.flow.Flow
import java.util.UUID

/**
 * The chat with the office (android/SPEC inv. 33): written messages wait in Room as PENDING and go out as CHAT_SEND
 * in /sync; the server's id comes back, so the next pull refreshes the same row instead of adding a copy.
 */
class ChatRepository(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val clock: ServerClock,
    private val state: AppState,
) {
    enum class Send { Queued, Empty, TooLong }

    val messages: Flow<List<MessageEntity>> = db.chat().observeAll()

    fun unread(seenAt: Long): Flow<Int> = db.chat().observeUnread(seenAt)

    /** Text only, 1–2000 characters after trimming, like the server. */
    suspend fun send(text: String): Send {
        val body = text.trim()
        if (body.isEmpty()) return Send.Empty
        if (body.length > MAX) return Send.TooLong
        db.chat().insert(
            MessageEntity(
                serverId = null,
                opId = UUID.randomUUID().toString(),
                fromDriver = true,
                body = body,
                createdAt = clock.now(),
                state = MessageEntity.PENDING,
                readByOfficeAt = null,
                fromServer = false,
            ),
        )
        return Send.Queued
    }

    suspend fun retry(localId: Long) = db.chat().retry(localId)

    /** True when every pending message got an answer (sent or refused). */
    suspend fun push(): Boolean {
        val pending = db.chat().pending()
        if (pending.isEmpty()) return true
        val out = BatchSender.send(pending, maxBatch = MAX_BATCH) { batch ->
            val ops = batch.map { SyncOpDto.ChatSend(it.opId.orEmpty(), it.body, Times.format(it.createdAt)) }
            when (val r = api.sync(ops)) {
                is ApiResult.Ok -> {
                    val byId = r.value.results.associateBy(OpResultDto::opId)
                    for (m in batch) byId[m.opId]?.let { db.chat().settle(m.opId.orEmpty(), it.messageId) }
                    Answer.Accepted(batch.associateWith { byId[it.opId]?.status ?: "APPLIED" })
                }
                is ApiResult.Failure ->
                    if (r.status in 400..499 && r.status != 401 && r.status != 429) Answer.BadRequest else Answer.Retry
                ApiResult.Offline, ApiResult.Unauthorized -> Answer.Retry
            }
        }
        if (out.rejected.isNotEmpty()) db.chat().markFailed(out.rejected.mapNotNull { it.opId })
        return !out.stoppedEarly
    }

    /**
     * New messages since the cursor. Returns the office messages this phone had not seen — the notifier tells the
     * driver about each exactly once (inv. 34).
     */
    suspend fun pull(): List<MessageEntity>? {
        // The server's own cursor (server inv. 53); the newest server row only for servers that do not send one.
        val after = state.chatCursor ?: db.chat().cursor()?.let { Times.format(it) }
        val r = api.chat(after) as? ApiResult.Ok ?: return null
        val fresh = mutableListOf<MessageEntity>()
        for (m in r.value.messages) {
            val createdAt = Times.parse(m.createdAt) ?: continue
            val readByOffice = Times.parse(m.readByOfficeAt)
            if (db.chat().byServerId(m.id) != null) {
                db.chat().refresh(m.id, createdAt, readByOffice)
                continue
            }
            val row = MessageEntity(
                serverId = m.id,
                opId = null,
                fromDriver = m.fromDriver,
                body = m.body,
                createdAt = createdAt,
                state = MessageEntity.SENT,
                readByOfficeAt = readByOffice,
                fromServer = true,
            )
            db.chat().insert(row)
            if (!m.fromDriver) fresh += row
        }
        r.value.cursor?.let(state::setChatCursor)
        return fresh
    }

    /** No pull yet since sign-in: what comes now is history, not news (inv. 34). */
    suspend fun neverPulled(): Boolean = state.chatCursor == null && db.chat().cursor() == null

    /** The phone keeps 90 days too (server inv. 51). */
    suspend fun purge(now: Long) = db.chat().purgeBefore(now - KEEP_MS)

    suspend fun clear() {
        db.chat().clear()
        state.setChatCursor(null)
    }

    companion object {
        const val MAX = 2000
        private const val MAX_BATCH = 50
        private const val KEEP_MS = 90 * 86_400_000L
    }
}
