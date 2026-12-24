package eu.carbonstealth.rotta.push

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import eu.carbonstealth.rotta.net.PushConfigDto

/**
 * Firebase Messaging, started by hand with the details the server sends after sign-in (android/SPEC inv. 35):
 * no google-services.json, no Google Services plugin, no init at app start. Without details Firebase is never
 * started, so the phone never talks to Google. Only messaging: no Analytics, no Crashlytics.
 */
object PushChannels {
    fun create(context: Context, config: () -> PushConfigDto?): PushChannel = FcmChannel(context.applicationContext, config)
}

internal class FcmChannel(private val context: Context, private val config: () -> PushConfigDto?) : PushChannel {

    /**
     * The started Firebase, or null without details. A different project from the server takes effect after the
     * app restarts: Firebase is started once per process.
     */
    internal fun ensure(): FirebaseApp? {
        FirebaseApp.getApps(context).firstOrNull()?.let { return it }
        val c = config() ?: return null
        return FirebaseApp.initializeApp(
            context,
            FirebaseOptions.Builder()
                .setApplicationId(c.appId)
                .setApiKey(c.apiKey)
                .setProjectId(c.projectId)
                .setGcmSenderId(c.senderId)
                .build(),
        )
    }

    /** Registration by Firebase Installation ID; ends in [RottaMessagingService.onRegistered]. */
    override fun register(): Boolean {
        ensure() ?: return false
        FirebaseMessaging.getInstance().register()
        return true
    }

    /** After sign-out; a phone that never started Firebase has nothing to end. */
    override fun forget() {
        if (FirebaseApp.getApps(context).isEmpty()) return
        FirebaseMessaging.getInstance().unregister()
    }
}
