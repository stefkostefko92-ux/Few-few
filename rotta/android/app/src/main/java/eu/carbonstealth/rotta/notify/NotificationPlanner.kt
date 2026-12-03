package eu.carbonstealth.rotta.notify

/**
 * What to tell the driver after a sync (android/SPEC inv. 34). Pure: the data before and after the pull in,
 * the notices out. Each office message and each trip version is told once; the first snapshot after sign-in
 * is not news, and neither is the chat history of the first pull (the caller passes no messages then).
 * Every new open trip is told, whatever its date and even on screen; changes only for today and tomorrow.
 */
data class TripSnapshot(val id: String, val date: String, val version: Int, val stops: Int, val label: String?, val status: String)

/** How the notice names the trip's day: "oggi", "domani" or the date itself. */
enum class TripDay { TODAY, TOMORROW, OTHER }

sealed interface Notice {
    data class Messages(val count: Int, val latest: String) : Notice
    data class TripNew(val id: String, val date: String, val day: TripDay, val stops: Int, val label: String?) : Notice
    data class TripChanged(val id: String, val today: Boolean, val label: String?) : Notice
}

object NotificationPlanner {
    fun plan(
        before: Map<String, Int>,
        after: List<TripSnapshot>,
        newOfficeMessages: List<String>,
        today: String,
        tomorrow: String,
        firstSnapshot: Boolean,
        foreground: Boolean = false,
    ): List<Notice> = buildList {
        // On screen the chat and the trip list update themselves; a new trip is told anyway (the driver may be driving).
        if (!foreground && newOfficeMessages.isNotEmpty()) add(Notice.Messages(newOfficeMessages.size, newOfficeMessages.last()))
        if (firstSnapshot) return@buildList
        for (t in after) {
            val old = before[t.id]
            val near = t.date == today || t.date == tomorrow
            when {
                old == null -> if (t.status in OPEN) add(Notice.TripNew(t.id, t.date, dayOf(t.date, today, tomorrow), t.stops, t.label))
                // A finished trip was finished by this driver: the server closes it after the last stop.
                !foreground && near && t.version > old && t.status != "COMPLETED" ->
                    add(Notice.TripChanged(t.id, t.date == today, t.label))
            }
        }
    }

    private val OPEN = setOf("PLANNED", "IN_PROGRESS")

    private fun dayOf(date: String, today: String, tomorrow: String): TripDay = when (date) {
        today -> TripDay.TODAY
        tomorrow -> TripDay.TOMORROW
        else -> TripDay.OTHER
    }
}

/** Whether "Oggi" offers to turn notifications on: Android 13+ asks at runtime, once (android/SPEC inv. 34). */
object NotificationAsk {
    fun shouldOffer(sdk: Int, granted: Boolean, asked: Boolean): Boolean = sdk >= 33 && !granted && !asked
}

/** Posts the notices; on screen the planner leaves only a new trip (inv. 34). */
fun interface Notifier {
    fun post(notices: List<Notice>)
}

/** Whether an activity of the app is started: set by MainActivity, read by the sync. */
object AppVisibility {
    @Volatile var foreground: Boolean = false
}
