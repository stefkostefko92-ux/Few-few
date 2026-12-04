package eu.carbonstealth.rotta.push

/**
 * How the server's content-free "sync" signal reaches the phone (android/SPEC inv. 35). Builds without the
 * Firebase project have none: the phone then syncs every 15 minutes and on every return to the app.
 */
interface PushChannel {
    /**
     * Asks the platform to register this phone. The id (Firebase Installation ID) arrives later, through the
     * messaging service, into [eu.carbonstealth.rotta.data.AppState.setPushId]. False when nothing could start yet
     * (the server has not sent Firebase's details): the next round asks again.
     */
    fun register(): Boolean

    /** After sign-out: the registration ends, so a signed-out phone gets no signals. */
    fun forget()
}
