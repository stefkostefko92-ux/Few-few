package eu.carbonstealth.rotta.security

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * When the app asks for the phone's own unlock again (android/SPEC inv. 51): at every cold start, and after
 * [GRACE_MS] outside the app. The pause covers a photo, a scan or a look at the navigator without asking each time.
 */
object AppLockPolicy {
    const val GRACE_MS = 5 * 60_000L

    fun lockOnReturn(enabled: Boolean, backgroundSince: Long?, now: Long): Boolean =
        enabled && backgroundSince != null && now - backgroundSince >= GRACE_MS
}

/**
 * The optional app lock (android/SPEC inv. 51): off by default, a phone setting kept across sign-out like the theme.
 * It only covers the screen — the trip's GPS, the outbox and the sync keep running underneath.
 */
class AppLock(context: Context) {
    private val prefs = context.getSharedPreferences("rotta_lock", Context.MODE_PRIVATE)

    private val _enabled = MutableStateFlow(prefs.getBoolean(K_ENABLED, false))
    val enabled: StateFlow<Boolean> = _enabled.asStateFlow()

    private val _locked = MutableStateFlow(_enabled.value)

    /** The screen is covered until the phone confirms it is the owner. */
    val locked: StateFlow<Boolean> = _locked.asStateFlow()

    @Volatile private var backgroundSince: Long? = null

    /** Turning it on happens inside an unlocked app: nothing to unlock now. Off — nothing is covered. */
    fun setEnabled(on: Boolean) {
        prefs.edit(commit = true) { putBoolean(K_ENABLED, on) }
        _enabled.value = on
        _locked.value = false
    }

    fun onBackground(now: Long) {
        backgroundSince = now
    }

    fun onForeground(now: Long) {
        if (AppLockPolicy.lockOnReturn(_enabled.value, backgroundSince, now)) _locked.value = true
        backgroundSince = null
    }

    fun unlocked() {
        _locked.value = false
    }

    private companion object {
        const val K_ENABLED = "enabled"
    }
}
