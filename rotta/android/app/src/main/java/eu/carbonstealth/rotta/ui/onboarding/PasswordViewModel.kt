package eu.carbonstealth.rotta.ui.onboarding

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.PasswordRules
import eu.carbonstealth.rotta.data.DeviceSession
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** „Nuova password“ (android/SPEC inv. 30): the temporary password is filled in from memory when there is one. */
class PasswordViewModel(private val device: DeviceSession) : ViewModel() {
    val current = TextFieldState(device.pendingPassword.orEmpty())
    val fresh = TextFieldState()
    val confirm = TextFieldState()
    val fields = PasswordFields(current, fresh, confirm)

    private val status = MutableStateFlow(PasswordStatus(busy = false, error = null))

    private val problems = combine(
        snapshotFlow { current.text.toString() },
        snapshotFlow { fresh.text.toString() },
        snapshotFlow { confirm.text.toString() },
    ) { c, n, k -> PasswordRules.check(c, n, k) }

    val ui: StateFlow<PasswordUi> = combine(status, problems) { s, p -> PasswordUi(p, s.busy, s.error) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, PasswordUi(PasswordRules.check(current.text.toString(), "", ""), busy = false, error = null))

    fun save() {
        val s = status.value
        if (s.busy) return
        val c = current.text.toString()
        val n = fresh.text.toString()
        if (PasswordRules.check(c, n, confirm.text.toString()).isNotEmpty()) return
        status.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val error = when (device.changePassword(c, n)) {
                DeviceSession.PasswordChange.Ok -> null
                DeviceSession.PasswordChange.WrongCurrent -> R.string.pw_err_wrong
                DeviceSession.PasswordChange.Same -> R.string.pw_err_same
                DeviceSession.PasswordChange.Rejected -> R.string.pw_err_rejected
                DeviceSession.PasswordChange.Offline -> R.string.act_err_offline
                DeviceSession.PasswordChange.Failed -> R.string.pw_err_failed
            }
            if (error == null) listOf(current, fresh, confirm).forEach { it.clearText() }
            status.update { it.copy(busy = false, error = error) }
        }
    }

    private data class PasswordStatus(val busy: Boolean, val error: Int?)
}
