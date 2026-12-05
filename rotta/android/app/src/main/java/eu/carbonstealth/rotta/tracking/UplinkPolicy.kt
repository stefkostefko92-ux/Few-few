package eu.carbonstealth.rotta.tracking

/** What a server answer does to the tracking queue (android/SPEC inv. 18). */
object UplinkPolicy {
    sealed interface Outcome {
        data object Ok : Outcome
        data object NotFound : Outcome
        data object BadRequest : Outcome
        data object Network : Outcome
        data object Server : Outcome
        data class Conflict(val code: String?) : Outcome
    }

    enum class Effect {
        /** Remove the entries of this step and continue. */
        DeleteStep,
        /** Remove every entry of the same local session and continue. */
        DeleteSession,
        /** Remove every pending entry, stop the service and tell the driver. */
        WipeAndStop,
        /** Keep everything and try again with backoff. */
        RetryLater,
    }

    fun decide(outcome: Outcome): Effect = when (outcome) {
        Outcome.Ok, Outcome.BadRequest -> Effect.DeleteStep
        Outcome.NotFound -> Effect.DeleteSession
        Outcome.Network, Outcome.Server -> Effect.RetryLater
        is Outcome.Conflict -> when (outcome.code) {
            "TRACKING_NOT_AUTHORIZED" -> Effect.WipeAndStop
            "NO_SESSION" -> Effect.DeleteSession
            else -> Effect.DeleteStep
        }
    }
}
