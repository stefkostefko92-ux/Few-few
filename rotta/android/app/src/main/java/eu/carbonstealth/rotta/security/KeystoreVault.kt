package eu.carbonstealth.rotta.security

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import androidx.core.content.edit
import eu.carbonstealth.rotta.net.RefreshTokenVault
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Encrypts small secrets. The production one is backed by Android Keystore; tests use a fake. */
interface TokenCipher {
    fun encrypt(plain: ByteArray): ByteArray

    fun decrypt(sealed: ByteArray): ByteArray

    fun destroy()
}

/**
 * AES-256-GCM key in Android Keystore, not exportable (android/SPEC inv. 2). No user authentication and no
 * unlocked-device requirement: sync and the trip service must read the token with the screen locked.
 */
class KeystoreCipher(private val alias: String = "rotta.refresh.v1") : TokenCipher {
    private val keyStore: KeyStore by lazy { KeyStore.getInstance(PROVIDER).apply { load(null) } }

    override fun encrypt(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return cipher.iv + cipher.doFinal(plain)
    }

    override fun decrypt(sealed: ByteArray): ByteArray {
        if (sealed.size <= IV_BYTES) throw GeneralSecurityException("short ciphertext")
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, existingKey(), GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
        return cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    }

    override fun destroy() {
        if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias)
    }

    private fun existingKey(): SecretKey =
        (keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.secretKey
            ?: throw GeneralSecurityException("no key")

    private fun key(): SecretKey =
        (keyStore.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.secretKey ?: generate()

    private fun generate(): SecretKey {
        fun spec(strongBox: Boolean) = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(KEY_BITS)
            .setRandomizedEncryptionRequired(true)
            .apply { if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(true) }
            .build()

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                generator.init(spec(strongBox = true))
                return generator.generateKey()
            } catch (_: StrongBoxUnavailableException) {
                // Most driver phones have no StrongBox: the TEE-backed key below is the normal case.
            }
        }
        generator.init(spec(strongBox = false))
        return generator.generateKey()
    }

    private companion object {
        const val PROVIDER = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val KEY_BITS = 256
        const val IV_BYTES = 12
        const val TAG_BITS = 128
    }
}

/** The refresh token, sealed with [TokenCipher] in app-private preferences, written with commit(). */
class KeystoreVault(context: Context, private val cipher: TokenCipher) : RefreshTokenVault {
    private val prefs = context.getSharedPreferences("rotta_vault", Context.MODE_PRIVATE)

    override fun load(): String? {
        val stored = prefs.getString(KEY, null) ?: return null
        return try {
            String(cipher.decrypt(Base64.decode(stored, Base64.NO_WRAP)), Charsets.UTF_8)
        } catch (_: GeneralSecurityException) {
            // Invalidated key (new screen lock, restore): the phone counts as not activated (inv. 2).
            clear()
            null
        } catch (_: IllegalArgumentException) {
            clear()
            null
        } catch (_: ProviderException) {
            // Some Keystores fail with a runtime exception instead (a hardware error after an update or a restore).
            clear()
            null
        } catch (_: IllegalStateException) {
            clear()
            null
        }
    }

    // commit() and its result are the point here: a token that was not durably written must not be used
    // (android/SPEC inv. 3), so neither apply() nor the KTX edit {} (which returns Unit) will do.
    @SuppressLint("ApplySharedPref", "UseKtx")
    override fun save(token: String): Boolean = try {
        val sealed = Base64.encodeToString(cipher.encrypt(token.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
        prefs.edit().putString(KEY, sealed).commit()
    } catch (_: GeneralSecurityException) {
        false
    } catch (_: ProviderException) {
        false
    } catch (_: IllegalStateException) {
        false
    }

    override fun clear() {
        prefs.edit(commit = true) { clear() }
        try {
            cipher.destroy()
        } catch (_: GeneralSecurityException) {
            // Nothing left to protect once the stored token is gone.
        } catch (_: ProviderException) {
            // The same: the token is already removed from the preferences.
        } catch (_: IllegalStateException) {
            // The same.
        }
    }

    private companion object {
        const val KEY = "refresh"
    }
}
