package eu.carbonstealth.rotta.security

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.getSystemService

/**
 * The phone's own unlock — fingerprint, face, PIN, pattern or password — through the system screens only
 * (android/SPEC inv. 51). Rotta never sees or keeps any of it. Android 11+ uses the system prompt; 8–10 use the
 * screen lock confirmation. Created in `onCreate`, before the activity starts (the result launcher needs that).
 */
class DeviceAuth(private val activity: ComponentActivity) {
    private val keyguard: KeyguardManager? = activity.getSystemService()
    private var pending: (() -> Unit)? = null
    private val confirm: ActivityResultLauncher<Intent> =
        activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            val ok = pending
            pending = null
            if (r.resultCode == Activity.RESULT_OK) ok?.invoke()
        }

    /** The phone has a screen lock: without one there is nothing to ask, and the option cannot be turned on. */
    fun available(): Boolean = keyguard?.isDeviceSecure == true

    fun ask(title: String, onSuccess: () -> Unit) {
        if (!available()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            BiometricPrompt.Builder(activity)
                .setTitle(title)
                .setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL)
                .build()
                .authenticate(
                    CancellationSignal(),
                    activity.mainExecutor,
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = onSuccess()
                    },
                )
        } else {
            @Suppress("DEPRECATION") // the only system confirmation of the screen lock on Android 8–10
            val intent = keyguard?.createConfirmDeviceCredentialIntent(title, null) ?: return
            pending = onSuccess
            confirm.launch(intent)
        }
    }
}
