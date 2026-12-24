package eu.carbonstealth.rotta.push

import android.annotation.SuppressLint
import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import eu.carbonstealth.rotta.RottaApp
import eu.carbonstealth.rotta.sync.SyncScheduler

/**
 * The server's push carries only {t: "sync"} (server inv. 54, 87): the phone fetches the news over its own channel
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

    override fun onMessageReceived(message: RemoteMessage) = onSignal(applicationContext, message.data)

    companion object {
        /**
         * Only expedited work, then return (android/SPEC inv. 35): right after a high-priority message the system
         * lets expedited work start even in Doze, and the round is no longer bound to the message's short window.
         */
        fun onSignal(context: Context, data: Map<String, String>) {
            if (data["t"] == "sync") SyncScheduler.kick(context, expedited = true)
        }
    }
}
