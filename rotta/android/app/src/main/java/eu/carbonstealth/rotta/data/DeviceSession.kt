package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.ActivationCode
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.AuthSession
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.tracking.TrackingRepository

/** Activation, revocation and „Scollega il telefono“ (android/SPEC inv. 1, 4). */
class DeviceSession(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val auth: AuthSession,
    private val state: AppState,
    private val proofs: ProofRepository,
    private val tracking: TrackingRepository,
    private val stopTracking: () -> Unit,
) {
    sealed interface Activation {
        data object Ok : Activation
        data object InvalidCode : Activation
        data object Offline : Activation
        data object Failed : Activation
    }

    suspend fun activate(code: String, label: String?): Activation {
        val clean = ActivationCode.fromQr(code) ?: ActivationCode.fromTyped(code) ?: return Activation.InvalidCode
        return when (val r = api.activate(clean, label?.take(80))) {
            is ApiResult.Ok -> {
                val a = r.value
                val previous = state.revocation.value
                // Kept work belongs to the driver it was recorded for; anyone else starts clean (inv. 4).
                if (previous != null && previous.driverId != a.driver.id) wipeData()
                if (!auth.start(a.accessToken, a.refreshToken)) return Activation.Failed
                state.setIdentity(Identity(a.driver.id, "${a.driver.firstName} ${a.driver.lastName}".trim(), a.company.name, a.deviceId))
                Activation.Ok
            }
            is ApiResult.Failure -> if (r.status == 401 || r.status == 400) Activation.InvalidCode else Activation.Failed
            ApiResult.Offline -> Activation.Offline
            ApiResult.Unauthorized -> Activation.InvalidCode
        }
    }

    /** Called by [AuthSession] on 401 INVALID_TOKEN: tokens and positions go now, unsent work is kept. */
    suspend fun onRevoked(now: Long) {
        stopTracking()
        tracking.wipe()
        state.markRevoked(now)
    }

    suspend fun unsentCount(): Int = db.outbox().pendingCount() + db.proofs().pendingCount()

    /** „Scollega il telefono“: the server forgets this device, then the phone forgets everything. */
    suspend fun logout(): Boolean {
        val r = api.logout()
        if (r is ApiResult.Offline) return false
        stopTracking()
        auth.forget()
        wipeData()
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
