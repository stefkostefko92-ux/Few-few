package eu.carbonstealth.rotta.net

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Where the refresh token lives (Keystore-encrypted in the app; in memory in tests). */
interface RefreshTokenVault {
    fun load(): String?

    /** Synchronous and durable; false means the token must not be used (android/SPEC inv. 3). */
    fun save(token: String): Boolean

    fun clear()
}

sealed interface RefreshResult {
    data class Ok(val access: String, val refresh: String) : RefreshResult
    /** 401 INVALID_TOKEN: the device is revoked (android/SPEC inv. 4). */
    data object Invalid : RefreshResult
}

/**
 * The device session: the access token stays in memory, one refresh at a time for the whole process (UI,
 * WorkManager and the tracking service share this instance). Network errors propagate as IOException.
 */
class AuthSession(
    private val vault: RefreshTokenVault,
    private val onRevoked: suspend () -> Unit,
    private val refresher: suspend (String) -> RefreshResult,
) {
    private val mutex = Mutex()

    @Volatile private var access: String? = null

    suspend fun accessToken(): String? = access ?: refreshAfter(null)

    /** Refreshes unless another caller already replaced [failed]; returns the token to retry with. */
    suspend fun refreshAfter(failed: String?): String? = mutex.withLock {
        val current = access
        if (current != null && current != failed) return@withLock current
        access = null
        val stored = vault.load() ?: return@withLock null
        when (val result = refresher(stored)) {
            is RefreshResult.Ok -> {
                if (!vault.save(result.refresh)) return@withLock null
                access = result.access
                result.access
            }
            RefreshResult.Invalid -> {
                vault.clear()
                onRevoked()
                null
            }
        }
    }

    /** After activation: the first pair comes from the server's activate answer. */
    suspend fun start(accessToken: String, refreshToken: String): Boolean = mutex.withLock {
        if (!vault.save(refreshToken)) return@withLock false
        access = accessToken
        true
    }

    suspend fun forget() = mutex.withLock {
        access = null
        vault.clear()
    }
}
