package eu.carbonstealth.rotta.push

import android.content.Context

/** This build has no Firebase project: no push, no Google messaging library (android/SPEC inv. 35). */
object PushChannels {
    @Suppress("UNUSED_PARAMETER")
    fun create(context: Context): PushChannel? = null
}
