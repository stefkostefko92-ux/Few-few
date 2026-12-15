package eu.carbonstealth.rotta.sync

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch

/**
 * The live channel's signals run the round here, in the app's process, without WorkManager (android/SPEC inv. 44):
 * the app is in front, so nothing waits for the system. A burst coalesces — while a round runs, any number of new
 * signals add exactly one round after it. [after] gets the result, or null when the round threw.
 */
class RoundTrigger(
    scope: CoroutineScope,
    private val round: suspend () -> SyncEngine.Result,
    private val after: (SyncEngine.Result?) -> Unit,
) {
    private val signals = Channel<Unit>(Channel.CONFLATED)

    init {
        scope.launch {
            for (signal in signals) {
                val result = try {
                    round()
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    null
                }
                // A throwing fallback must not end the loop: later signals would do nothing until a restart.
                try {
                    after(result)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    Unit
                }
            }
        }
    }

    fun fire() {
        signals.trySend(Unit)
    }

    internal fun close() {
        signals.close()
    }
}
