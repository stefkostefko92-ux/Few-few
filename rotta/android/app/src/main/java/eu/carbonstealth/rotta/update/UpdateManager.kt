package eu.carbonstealth.rotta.update

import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.AppReleaseDto
import eu.carbonstealth.rotta.net.DriverApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

/** What the app knows about its own updates (android/SPEC inv. 41). */
sealed interface UpdateState {
    data object None : UpdateState
    data class Available(val release: AppReleaseDto) : UpdateState
    /** Below the minimum the company's server still supports: the app asks to update before anything else. */
    data class Required(val release: AppReleaseDto) : UpdateState
}

enum class InstallOutcome { Started, NeedsPermission, Offline, BadChecksum, BadSigner, WrongVersion, Nothing }

/** What the manual "check for updates" found: up to date, a newer version (its banner shows), or no answer. */
enum class UpdateCheck { UpToDate, Newer, Failed }

object UpdatePolicy {
    fun decide(current: Int, latest: AppReleaseDto?): UpdateState = when {
        latest == null || latest.versionCode <= current -> UpdateState.None
        current < latest.minSupported -> UpdateState.Required(latest)
        else -> UpdateState.Available(latest)
    }
}

/** What the system reads from a downloaded APK before it goes anywhere near the installer. */
interface ApkCheck {
    /** Same signing certificate as the installed app: an APK signed by anyone else is never offered to the system. */
    fun sameSigner(apk: File): Boolean

    /** The versionCode inside the file; null when the system cannot read it. */
    fun versionCode(apk: File): Long?
}

interface ApkInstaller {
    /** Android 8+: the driver allowed Rotta to install apps ("unknown sources" for Rotta only). */
    fun canInstall(): Boolean

    fun install(apk: File)
}

/**
 * Check, download, verify, install (android/SPEC inv. 41). The APK comes only from our server, its SHA-256 must
 * match the release, its versionCode must be the one announced, and its signer must be ours; anything else is
 * deleted, never installed. A file with the installed version would install, restart the app and ask again:
 * the driver would be stuck in that loop.
 *
 * `enabled = false` is the Google Play build: Play alone updates an app it distributes, so this one never asks our
 * server, never downloads and never installs (android/SPEC inv. 41).
 */
class UpdateManager(
    private val api: DriverApi,
    private val dir: File,
    private val currentCode: Int,
    private val check: ApkCheck,
    private val installer: ApkInstaller,
    val enabled: Boolean = true,
) {
    private val _state = MutableStateFlow<UpdateState>(UpdateState.None)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    @Volatile private var checkedAt = 0L

    /** At start and then every few hours while the app is used; the server is asked at most that often. */
    suspend fun checkIfDue(now: Long = System.currentTimeMillis()) {
        if (!enabled) return
        if (now - checkedAt < CHECK_EVERY_MS) return
        checkedAt = now
        check()
    }

    /** The server's answer; null when it could not be asked (no network or an error) — the state stays as it was. */
    suspend fun check(): UpdateState? {
        if (!enabled) return UpdateState.None
        val r = api.appLatest()
        if (r !is ApiResult.Ok) return null
        _state.value = UpdatePolicy.decide(currentCode, r.value.latest)
        return _state.value
    }

    suspend fun install(): InstallOutcome {
        if (!enabled) return InstallOutcome.Nothing
        val release = when (val s = _state.value) {
            is UpdateState.Available -> s.release
            is UpdateState.Required -> s.release
            UpdateState.None -> return InstallOutcome.Nothing
        }
        if (!installer.canInstall()) return InstallOutcome.NeedsPermission
        val apk = withContext(Dispatchers.IO) {
            dir.mkdirs()
            dir.listFiles().orEmpty().forEach { it.delete() }
            File(dir, "rotta-${release.versionCode}.apk")
        }
        if (api.downloadApk(apk) !is ApiResult.Ok) return InstallOutcome.Offline
        if (withContext(Dispatchers.IO) { sha256(apk) } != release.sha256.lowercase()) {
            apk.delete()
            return InstallOutcome.BadChecksum
        }
        if (check.versionCode(apk) != release.versionCode.toLong()) {
            apk.delete()
            return InstallOutcome.WrongVersion
        }
        if (!check.sameSigner(apk)) {
            apk.delete()
            return InstallOutcome.BadSigner
        }
        installer.install(apk)
        return InstallOutcome.Started
    }

    private companion object {
        const val CHECK_EVERY_MS = 6 * 3_600_000L
    }

    private fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
