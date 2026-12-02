package eu.carbonstealth.rotta.push

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import eu.carbonstealth.rotta.BuildConfig

/**
 * Firebase Messaging, set up by hand from the build's rotta.firebase.* values (no google-services.json, no
 * Google Services plugin). Only messaging: no Analytics, no Crashlytics (android/SPEC inv. 35).
 */
object PushChannels {
    fun create(context: Context): PushChannel {
        if (FirebaseApp.getApps(context).isEmpty()) {
            FirebaseApp.initializeApp(
                context,
                FirebaseOptions.Builder()
                    .setApplicationId(BuildConfig.FIREBASE_APPID)
                    .setApiKey(BuildConfig.FIREBASE_APIKEY)
                    .setProjectId(BuildConfig.FIREBASE_PROJECTID)
                    .setGcmSenderId(BuildConfig.FIREBASE_SENDERID)
                    .build(),
            )
        }
        return FcmChannel
    }
}

/**
 * Registration by Firebase Installation ID (firebase-messaging 25.1+): register() ends in
 * [RottaMessagingService.onRegistered]. A failed call is simply asked again by a later sync round.
 */
private object FcmChannel : PushChannel {
    override fun register() {
        FirebaseMessaging.getInstance().register()
    }

    override fun forget() {
        FirebaseMessaging.getInstance().unregister()
    }
}
