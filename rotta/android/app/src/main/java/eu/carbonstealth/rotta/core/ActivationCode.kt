package eu.carbonstealth.rotta.core

/**
 * The one-time activation code `<uuid>.<secret>` (server SPEC inv. 8). The QR carries `rotta1:<code>` and nothing
 * else: the server address is fixed at build time, so a forged QR cannot redirect the phone (android/SPEC inv. 1).
 */
object ActivationCode {
    const val QR_PREFIX = "rotta1:"
    private const val MAX_INPUT = 200
    private val CODE =
        Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\.[A-Za-z0-9_-]{16,64}$")

    fun fromQr(raw: String): String? {
        if (raw.length > MAX_INPUT) return null
        val text = raw.trim()
        if (!text.startsWith(QR_PREFIX)) return null
        return text.removePrefix(QR_PREFIX).takeIf(CODE::matches)
    }

    fun fromTyped(raw: String): String? {
        if (raw.length > MAX_INPUT) return null
        val compact = raw.filterNot(Char::isWhitespace).removePrefix(QR_PREFIX)
        return compact.takeIf(CODE::matches)
    }
}
