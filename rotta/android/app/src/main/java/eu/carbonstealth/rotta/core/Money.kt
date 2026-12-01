package eu.carbonstealth.rotta.core

import java.math.BigDecimal
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/** Cash on delivery in whole euro cents (server SPEC inv. 25; android/SPEC inv. 10). No Double on the path. */
object Money {
    const val MAX_CENTS = 5_000_000L
    private const val MAX_LEN = 20
    private val ALLOWED = Regex("^[0-9.,\\s  ]+$")

    /**
     * Accepts the separators of every app language. The last `.` or `,` followed by one or two digits is the
     * decimal separator; any other separator groups thousands and must be followed by exactly three digits.
     */
    fun parseCents(raw: String): Long? {
        val text = raw.trim().removePrefix("€").removeSuffix("€").trim()
        if (text.isEmpty() || text.length > MAX_LEN || !ALLOWED.matches(text)) return null
        val compact = text.filterNot { it.isWhitespace() || it == ' ' || it == ' ' }
        val lastSep = compact.indexOfLast { it == '.' || it == ',' }
        val tail = if (lastSep >= 0) compact.substring(lastSep + 1) else ""
        val hasDecimals = lastSep >= 0 && tail.length in 1..2
        val intPart = if (hasDecimals) compact.substring(0, lastSep) else compact
        val decPart = if (hasDecimals) tail.padEnd(2, '0') else "00"
        val groups = intPart.split('.', ',')
        if (groups.any { it.isEmpty() && groups.size > 1 }) return null
        if (groups.size > 1 && (groups.first().length !in 1..3 || groups.drop(1).any { it.length != 3 })) return null
        val digits = groups.joinToString("")
        if (digits.isEmpty() || digits.length > 9) return null
        val cents = BigDecimal(digits).movePointRight(2).add(BigDecimal(decPart)).longValueExact()
        return cents.takeIf { it in 0..MAX_CENTS }
    }

    /** "1.250,00" / "1,250.00" — the currency sign is drawn by the UI. */
    fun formatAmount(cents: Long, locale: Locale): String {
        val format = DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(locale))
        return format.format(BigDecimal.valueOf(cents, 2))
    }
}
