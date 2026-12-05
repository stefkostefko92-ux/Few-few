package eu.carbonstealth.rotta.security

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.security.ProviderException

/**
 * Some phones answer a broken Keystore with a runtime exception (ProviderException, IllegalStateException), not a
 * GeneralSecurityException. The app must not crash at start: the phone counts as not activated (inv. 2).
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class KeystoreVaultTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    private class Plain : TokenCipher {
        var fail: RuntimeException? = null
        override fun encrypt(plain: ByteArray): ByteArray = fail?.let { throw it } ?: plain
        override fun decrypt(sealed: ByteArray): ByteArray = fail?.let { throw it } ?: sealed
        override fun destroy() = fail?.let { throw it } ?: Unit
    }

    @Test fun `a Keystore that fails at runtime reads as not activated and never crashes`() {
        for (e in listOf(ProviderException("keystore"), IllegalStateException("keystore"))) {
            val cipher = Plain()
            val vault = KeystoreVault(context, cipher)
            vault.clear()
            assertEquals(true, vault.save("R1"))
            assertEquals("R1", vault.load())
            cipher.fail = e
            assertFalse("${e::class.simpleName}: save", vault.save("R2"))
            assertNull("${e::class.simpleName}: load", vault.load())
            cipher.fail = null
            assertNull("the unreadable token is gone", vault.load())
        }
    }
}
