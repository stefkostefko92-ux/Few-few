package eu.carbonstealth.rotta.data

/** What a place needs (server inv. 86): the same closed list and order as the server; unknown names are dropped. */
enum class StopNeed { TAIL_LIFT, PALLET_JACK, CRANE, FORKLIFT, REFRIGERATED }

object StopNeeds {
    /** Known names only, in the list's order, once each — a newer server's name is not shown as something else. */
    fun of(names: Collection<String>): List<StopNeed> = StopNeed.entries.filter { it.name in names }

    fun encode(names: Collection<String>): String = of(names).joinToString(",") { it.name }

    fun decode(stored: String): List<StopNeed> = of(stored.split(',').filter { it.isNotBlank() })
}
