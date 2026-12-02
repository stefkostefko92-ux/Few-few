package eu.carbonstealth.rotta.data

/** The four outcomes of a stop and how they reach the server (android/SPEC §4). */
enum class Outcome(val opType: String, val code: String) {
    DONE("STOP_COMPLETE", "DONE"),
    PARTIAL("STOP_COMPLETE", "PARTIAL"),
    REFUSED("STOP_FAIL", "REFUSED"),
    ABSENT("STOP_FAIL", "ABSENT"),
    ;

    val closesAsDone: Boolean get() = opType == "STOP_COMPLETE"

    companion object {
        fun fromCode(code: String?): Outcome? = entries.firstOrNull { it.code == code }
    }
}

/** Server limits (src/services/sync.ts) checked before anything is queued (android/SPEC inv. 8). */
object Limits {
    const val NOTE = 1_000
    const val BARCODE = 64
    const val OUTCOME = 40
}
