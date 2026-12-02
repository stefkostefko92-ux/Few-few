package eu.carbonstealth.rotta.ui.onboarding

import android.os.Build
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.DeviceSession
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class ActivationViewModel(private val device: DeviceSession, language: String) : ViewModel() {
    private val _ui = MutableStateFlow(ActivationUi(language = language, typing = false, busy = false, error = null))
    val code = TextFieldState()
    val email = TextFieldState()
    val password = TextFieldState()
    val fields = LoginFields(email, password, code)
    val ui: StateFlow<ActivationUi> = _ui.asStateFlow()

    /** Email and password (android/SPEC inv. 29). The field is emptied at once: the password lives on only in memory. */
    fun login() {
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        val typedEmail = email.text.toString()
        val typedPassword = password.text.toString()
        viewModelScope.launch {
            val result = device.login(typedEmail, typedPassword, Build.MODEL)
            if (result == DeviceSession.Login.Ok) password.clearText()
            val error = when (result) {
                DeviceSession.Login.Ok -> null
                DeviceSession.Login.InvalidCredentials -> R.string.login_err_invalid
                DeviceSession.Login.NoDriverAccess -> R.string.login_err_no_driver
                DeviceSession.Login.RateLimited -> R.string.login_err_rate
                DeviceSession.Login.Offline -> R.string.act_err_offline
                DeviceSession.Login.Failed -> R.string.login_err_failed
            }
            _ui.update { it.copy(busy = false, error = error) }
        }
    }

    fun startTyping() = _ui.update { it.copy(typing = true, error = null) }
    fun cancelTyping() {
        code.clearText()
        _ui.update { it.copy(typing = false, error = null) }
    }
    fun scannerMissing() = _ui.update { it.copy(typing = true, error = R.string.act_err_scanner) }

    fun submit() = activate(code.text.toString())

    fun startDemo() {
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val ok = device.startDemo() == DeviceSession.Activation.Ok
            _ui.update { it.copy(busy = false, error = if (ok) null else R.string.act_err_failed) }
        }
    }

    fun activate(raw: String) {
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            val error = when (device.activate(raw, Build.MODEL)) {
                DeviceSession.Activation.Ok -> null
                DeviceSession.Activation.InvalidCode -> R.string.act_err_invalid
                DeviceSession.Activation.Offline -> R.string.act_err_offline
                DeviceSession.Activation.Failed -> R.string.act_err_failed
            }
            _ui.update { it.copy(busy = false, error = error) }
        }
    }
}
