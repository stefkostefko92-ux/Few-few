package eu.carbonstealth.rotta.demo

import eu.carbonstealth.rotta.net.ChatMessageDto
import eu.carbonstealth.rotta.net.HistoryPositionDto
import kotlinx.serialization.Serializable

/** What the demo "server" remembers between app starts (a JSON file in app-private storage). */
@Serializable
data class DemoState(
    val day: String = "",
    val started: Boolean = false,
    val status: Map<String, String> = emptyMap(),
    val outcome: Map<String, String> = emptyMap(),
    val collected: Map<String, Long> = emptyMap(),
    /** stopId → barcode → ISO time of the scan. */
    val scanned: Map<String, Map<String, String>> = emptyMap(),
    /** Results by opId, so a retried sync gets the same answer (like the real server). */
    val applied: Map<String, String> = emptyMap(),
    val sessionId: String? = null,
    val onBreak: Boolean = false,
    val positions: List<HistoryPositionDto> = emptyList(),
    /** The chat as the demo "server" keeps it; the office's greeting is added once. */
    val chat: List<ChatMessageDto> = emptyList(),
    val chatGreeted: Boolean = false,
    /** CHAT_SEND opId → message id, so a retried send gets the same id. */
    val chatIds: Map<String, String> = emptyMap(),
    /** stopId → the arrival announced with a delay (ISO). */
    val delays: Map<String, String> = emptyMap(),
    /** The pre-trip check of the demo trip: when it was sent and how many "no". */
    val checklistAt: String? = null,
    val checklistIssues: Int = 0,
    /** The odometer of the demo trip, START and END. */
    val odometer: Map<String, Int> = emptyMap(),
    /** stopId → the version the driver read („Letta“, server inv. 86): the version only, never a time. */
    val reads: Map<String, Int> = emptyMap(),
)
