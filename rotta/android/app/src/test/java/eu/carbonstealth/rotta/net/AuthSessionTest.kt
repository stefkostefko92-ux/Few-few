package eu.carbonstealth.rotta.net

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** android/SPEC inv. 3–4: one refresh at a time; the new refresh token is stored before use. */
class AuthSessionTest {
    private class MemoryVault(var token: String? = "R0", var failSave: Boolean = false) : RefreshTokenVault {
        override fun load(): String? = token
        override fun save(token: String): Boolean {
            if (failSave) return false
            this.token = token
            return true
        }
        override fun clear() { token = null }
    }

    @Test fun `parallel callers share one refresh`() = runTest {
        val vault = MemoryVault()
        var calls = 0
        val session = AuthSession(vault, onRevoked = {}) { rt ->
            calls++
            delay(50)
            RefreshResult.Ok(access = "A$calls", refresh = "${rt}x")
        }
        val tokens = (1..8).map { async { session.accessToken() } }.awaitAll()
        assertEquals(1, calls)
        assertTrue(tokens.all { it == "A1" })
        assertEquals("R0x", vault.token)
    }

    @Test fun `a 401 refreshes once even if many requests failed with the same token`() = runTest {
        val vault = MemoryVault()
        var calls = 0
        val session = AuthSession(vault, onRevoked = {}) { _ ->
            calls++
            RefreshResult.Ok(access = "A$calls", refresh = "R$calls")
        }
        val first = session.accessToken()
        val again = (1..5).map { async { session.refreshAfter(first) } }.awaitAll()
        assertEquals(2, calls)
        assertTrue(again.all { it == "A2" })
    }

    @Test fun `if the new refresh token cannot be stored it is not used`() = runTest {
        val vault = MemoryVault(failSave = true)
        val session = AuthSession(vault, onRevoked = {}) { _ -> RefreshResult.Ok("A1", "R1") }
        assertNull(session.accessToken())
        assertEquals("R0", vault.token)
    }

    @Test fun `an invalid refresh token reports the device as revoked`() = runTest {
        val vault = MemoryVault()
        var revoked = false
        val session = AuthSession(vault, onRevoked = { revoked = true }) { _ -> RefreshResult.Invalid }
        assertNull(session.accessToken())
        assertTrue(revoked)
        assertNull(vault.token)
    }

    @Test(expected = IOException::class)
    fun `a network error keeps the stored token and surfaces to the caller`() = runTest {
        val vault = MemoryVault()
        val session = AuthSession(vault, onRevoked = {}) { _ -> throw IOException("offline") }
        try {
            session.accessToken()
        } finally {
            assertEquals("R0", vault.token)
        }
    }

    @Test fun `no stored token means not activated`() = runTest {
        val session = AuthSession(MemoryVault(token = null), onRevoked = {}) { _ -> error("must not be called") }
        assertNull(session.accessToken())
    }
}
