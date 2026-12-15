package eu.carbonstealth.rotta.core

/**
 * The revision of the hours information this app shows (the `hi_*` and `hours_info_*` strings in the five languages;
 * server inv. 93, android/SPEC inv. 50). Raised together with the server's `HOURS_INFO_TEXT_REV` whenever the text
 * changes: `HoursInfoTextTest` fails until it is. The „Ho letto“ carries it, and the server refuses an older one; a
 * newer one from the server means this app shows an outdated text and asks for an update instead.
 */
object HoursInfoText {
    const val REV = 1

    /** The server asks for a text this app does not have: no „Ho letto“, only „Aggiorna l'app“. */
    fun outdated(serverRev: Int): Boolean = serverRev > REV
}
