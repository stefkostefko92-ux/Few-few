package eu.carbonstealth.rotta.demo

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
)
