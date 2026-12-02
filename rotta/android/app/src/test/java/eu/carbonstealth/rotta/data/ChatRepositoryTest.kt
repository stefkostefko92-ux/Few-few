package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The chat with the office, offline-first (android/SPEC inv. 33; server inv. 51–53). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class ChatRepositoryTest {
    private val f = Fixtures()
    private val chat = ChatRepository(f.db, f.api, f.clock)

    @After fun close() = f.close()

    @Test fun `a message waits offline, goes out as CHAT_SEND, and the pull does not duplicate it`() = runTest {
        f.identify()
        assertEquals(ChatRepository.Send.Queued, chat.send("  Arrivo tra 10 minuti  "))
        val pending = chat.messages.first().single()
        assertEquals(MessageEntity.PENDING, pending.state)
        assertEquals("Arrivo tra 10 minuti", pending.body)

        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("POST /sync", json(200, """{"results":[{"opId":"${pending.opId}","status":"APPLIED","messageId":"m-1"}]}"""))
        assertTrue(chat.push())
        val op = Json.parseToJsonElement(f.server.sent("POST /sync").single().body!!.utf8()).jsonObject
            .getValue("ops").jsonArray.single().jsonObject
        assertEquals("CHAT_SEND", op.getValue("type").jsonPrimitive.content)
        assertEquals(MessageEntity.SENT, chat.messages.first().single().state)

        f.server.on(
            "GET /chat",
            json(
                200,
                """{"messages":[
                {"id":"m-1","body":"Arrivo tra 10 minuti","fromDriver":true,"createdAt":"2026-12-02T08:00:00.000Z","readByOfficeAt":"2026-12-02T08:01:00.000Z"},
                {"id":"m-2","body":"Ok, grazie","fromDriver":false,"createdAt":"2026-12-02T08:02:00.000Z"}]}""",
            ),
        )
        val fresh = chat.pull()
        assertEquals(listOf("Ok, grazie"), fresh?.map { it.body })
        val all = chat.messages.first()
        assertEquals("no copy of the sent one", 2, all.size)
        assertTrue(all.first { it.serverId == "m-1" }.readByOfficeAt != null)
        assertNull("first pull has no cursor", f.server.sent("GET /chat").single().url.queryParameter("after"))

        f.server.on("GET /chat", json(200, """{"messages":[]}"""))
        chat.pull()
        assertEquals("2026-12-02T08:02:00Z", f.server.sent("GET /chat").last().url.queryParameter("after"))
    }

    @Test fun `a refused message stays as not sent and can be tried again`() = runTest {
        f.identify()
        chat.send("uno")
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("POST /sync", json(400, """{"error":"VALIDATION"}"""))
        chat.push()
        val failed = chat.messages.first().single()
        assertEquals(MessageEntity.FAILED, failed.state)
        chat.retry(failed.localId)
        assertEquals(MessageEntity.PENDING, chat.messages.first().single().state)
    }

    @Test fun `empty and too long never queue, and 90 days are kept`() = runTest {
        assertEquals(ChatRepository.Send.Empty, chat.send("   "))
        assertEquals(ChatRepository.Send.TooLong, chat.send("x".repeat(2001)))
        assertTrue(chat.messages.first().isEmpty())
        f.db.chat().insert(MessageEntity(serverId = "old", opId = null, fromDriver = false, body = "vecchio", createdAt = 0L, state = MessageEntity.SENT, readByOfficeAt = null, fromServer = true))
        chat.purge(now = 91 * 86_400_000L)
        assertTrue(chat.messages.first().isEmpty())
    }
}
