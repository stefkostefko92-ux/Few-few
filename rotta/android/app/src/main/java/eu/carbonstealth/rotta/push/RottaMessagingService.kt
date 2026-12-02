package eu.carbonstealth.rotta.push

import android.annotation.SuppressLint
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import eu.carbonstealth.rotta.RottaApp
import eu.carbonstealth.rotta.sync.SyncEngine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The server's push carries only {t: "sync"} (server inv. 54): the phone fetches the news over its own channel
 * and writes the notifications itself (android/SPEC inv. 34–35).
 *
 * The lint check still asks for onNewToken, which firebase-messaging 25.1+ deprecates together with tokens:
 * registration is by Firebase Installation ID and arrives in [onRegistered].
 */
@SuppressLint("MissingFirebaseInstanceTokenRefresh")
class RottaMessagingService : FirebaseMessagingService() {
    /** A new or rotated Firebase Installation ID: kept, then sent by the next round (once per device). */
    override fun onRegistered(installationId: String) {
        val graph = (application as RottaApp).graph
        graph.state.setPushId(installationId)
        graph.kickSync()
    }

    override fun onUnregistered(installationId: String) {
        (application as RottaApp).graph.state.setPushId(null)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["t"] != "sync") return
        val graph = (application as RottaApp).graph
        // A high-priority message opens a short window: one round now (this is a worker thread of Firebase),
        // WorkManager for whatever is left over.
        val result = try {
            runBlocking { withTimeoutOrNull(WINDOW_MS) { graph.sync.run() } }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // A failing round must not take the process down from a push: WorkManager tries again.
            null
        }
        when (result) {
            SyncEngine.Result.Done -> Unit
            SyncEngine.Result.TrackingRevoked -> graph.onTrackingRevoked()
            SyncEngine.Result.RetryLater, null -> graph.kickSync()
        }
    }

    private companion object {
        const val WINDOW_MS = 9_000L
    }
}
