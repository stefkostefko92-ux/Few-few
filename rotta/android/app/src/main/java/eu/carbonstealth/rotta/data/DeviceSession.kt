package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.ActivationCode
import eu.carbonstealth.rotta.demo.DemoBackend
import eu.carbonstealth.rotta.demo.DemoData
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.AuthSession
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.tracking.TrackingRepository

/** Activation, email login, the forced password change, revocation and „Scollega il telefono“ (android/SPEC inv. 1, 4, 29–31). */
class DeviceSession(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val auth: AuthSession,
    private val state: AppState,
    private val proofs: ProofRepository,
    private val tracking: TrackingRepository,
    private val stopTracking: () -> Unit,
    private val demoReset: () -> Unit = {},
    private val forgetPush: () -> Unit = {},
    private val forgetBrand: () -> Unit = {},
    private val forgetHours: () -> Unit = {},
) {
    sealed interface Activation {
        data object Ok : Activation
        data object InvalidCode : Activation
        data object Offline : Activation
        data object Failed : Activation
    }

    sealed interface Login {
        data object Ok : Login
        data object InvalidCredentials : Login
        data object NoDriverAccess : Login
        data object RateLimited : Login
        data object Offline : Login
        data object Failed : Login
    }

    sealed interface PasswordChange {
        data object Ok : PasswordChange
        data object WrongCurrent : PasswordChange
        data object Same : PasswordChange
        data object Rejected : PasswordChange
        data object Offline : PasswordChange
        data object Failed : PasswordChange
    }

    /**
     * The temporary password, kept in memory only until it is changed (android/SPEC inv. 29): the change screen
     * fills the "current password" with it. Never written to disk; a process death means typing it again.
     */
    @Volatile var pendingPassword: String? = null
        private set

    /** Email and password (server inv. 41). The email is trimmed and lower-cased like on the server. */
    suspend fun login(email: String, password: String, label: String?): Login {
        val cleanEmail = email.trim().lowercase()
        if (cleanEmail.isEmpty() || password.isEmpty()) return Login.InvalidCredentials
        return when (val r = api.login(cleanEmail, password, label?.take(80))) {
            is ApiResult.Ok -> {
                val a = r.value
                if (!signIn(a.driver.id, a.accessToken, a.refreshToken)) return Login.Failed
                state.setMustChangePassword(a.mustChangePassword)
                pendingPassword = if (a.mustChangePassword) password else null
                state.setIdentity(Identity(a.driver.id, "${a.driver.firstName} ${a.driver.lastName}".trim(), a.company.name, a.deviceId))
                Login.Ok
            }
            is ApiResult.Failure -> when {
                r.status == 401 || r.status == 400 -> Login.InvalidCredentials
                r.status == 403 && r.code == "NO_DRIVER_ACCESS" -> Login.NoDriverAccess
                r.status == 429 -> Login.RateLimited
                else -> Login.Failed
            }
            ApiResult.Offline -> Login.Offline
            ApiResult.Unauthorized -> Login.InvalidCredentials
        }
    }

    /** 403 here never signs the phone out: only 401 does (android/SPEC inv. 4, 31). */
    suspend fun changePassword(current: String, new: String): PasswordChange =
        when (val r = api.changePassword(current, new)) {
            is ApiResult.Ok -> {
                pendingPassword = null
                state.setMustChangePassword(false)
                PasswordChange.Ok
            }
            is ApiResult.Failure -> when {
                r.status == 403 && r.code == "REAUTH_FAILED" -> PasswordChange.WrongCurrent
                r.status == 400 && r.code == "SAME_PASSWORD" -> PasswordChange.Same
                r.status == 400 -> PasswordChange.Rejected
                else -> PasswordChange.Failed
            }
            ApiResult.Offline -> PasswordChange.Offline
            ApiResult.Unauthorized -> PasswordChange.Failed
        }

    /** Kept work belongs to the driver it was recorded for; anyone else starts clean (inv. 4). */
    private suspend fun signIn(driverId: String, access: String, refresh: String): Boolean {
        val previous = state.revocation.value
        if (previous != null && previous.driverId != driverId) wipeData()
        return auth.start(access, refresh)
    }

    suspend fun activate(code: String, label: String?): Activation {
        val clean = ActivationCode.fromQr(code) ?: ActivationCode.fromTyped(code) ?: return Activation.InvalidCode
        return when (val r = api.activate(clean, label?.take(80))) {
            is ApiResult.Ok -> {
                val a = r.value
                if (!signIn(a.driver.id, a.accessToken, a.refreshToken)) return Activation.Failed
                pendingPassword = null
                state.setMustChangePassword(false)
                state.setIdentity(Identity(a.driver.id, "${a.driver.firstName} ${a.driver.lastName}".trim(), a.company.name, a.deviceId))
                Activation.Ok
            }
            is ApiResult.Failure -> if (r.status == 401 || r.status == 400) Activation.InvalidCode else Activation.Failed
            ApiResult.Offline -> Activation.Offline
            ApiResult.Unauthorized -> Activation.InvalidCode
        }
    }

    /**
     * Called by [AuthSession] on 401 INVALID_TOKEN: tokens, positions, chat, hours (with the absences in them) and
     * the sheets go now; only the unsent outbox and proofs are kept (inv. 4).
     */
    suspend fun onRevoked(now: Long) {
        stopTracking()
        tracking.wipe()
        db.chat().clear()
        state.setChatCursor(null)
        db.hours().clear()
        forgetHours()
        state.setHoursEnabled(false)
        state.setHoursRejected(null)
        pendingPassword = null
        state.setMustChangePassword(false)
        state.markRevoked(now)
    }

    /** „Prova la demo“: the built-in backend answers instead of the server; the phone starts clean. */
    suspend fun startDemo(): Activation {
        wipeData()
        demoReset()
        state.clearRevocation()
        state.setDemo(true)
        if (!auth.start("demo-access", "demo-refresh")) {
            state.setDemo(false)
            return Activation.Failed
        }
        state.setIdentity(
            Identity(DemoData.DRIVER_ID, "${DemoData.DRIVER_FIRST} ${DemoData.DRIVER_LAST}", DemoData.COMPANY, DemoBackend.DEVICE),
        )
        return Activation.Ok
    }

    suspend fun unsentCount(): Int = db.outbox().pendingCount() + db.proofs().pendingCount()

    /** „Scollega il telefono“: the server forgets this device, then the phone forgets everything. */
    suspend fun logout(): Boolean {
        val r = api.logout()
        // Forget only once the server forgot this device (or already had): never on 5xx or no network.
        val gone = r is ApiResult.Ok || r is ApiResult.Unauthorized || (r is ApiResult.Failure && r.status == 401)
        if (!gone) return false
        stopTracking()
        auth.forget()
        forgetPush()
        forgetBrand()
        wipeData()
        demoReset()
        pendingPassword = null
        state.clear()
        return true
    }

    /** „Elimina dati“ after a revocation, or the 7-day limit (inv. 4). */
    suspend fun discardKept() {
        wipeData()
        state.clearRevocation()
    }

    suspend fun purgeExpiredKept(now: Long) {
        val r = state.revocation.value ?: return
        if (now - r.at > KEEP_MS) discardKept()
    }

    private suspend fun wipeData() {
        db.outbox().clear()
        db.chat().clear()
        db.hours().clear()
        forgetHours()
        // „Ore“ and its notice belong to the driver whose data goes: the next answer of the server opens it again.
        state.setHoursEnabled(false)
        state.setHoursRejected(null)
        // The chat goes with its cursor, or the next pull would start after messages the phone no longer has.
        state.setChatCursor(null)
        db.proofs().clear()
        proofs.wipeFiles()
        tracking.wipe()
        db.trips().clearParcels()
        db.trips().clearStops()
        db.trips().clearTrips()
    }

    private companion object {
        const val KEEP_MS = 7 * 86_400_000L
    }
}
