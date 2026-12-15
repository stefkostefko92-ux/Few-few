package eu.carbonstealth.rotta.ui.complete

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.core.Money
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.ImageNormalizer
import eu.carbonstealth.rotta.data.Outcome
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File

data class CompleteForm(
    val outcome: Outcome,
    val codError: Boolean = false,
    val busy: Boolean = false,
    /** Photos or scans still being cleaned (EXIF, size): confirming waits for them. */
    val processing: Int = 0,
    val imageError: Boolean = false,
)

/** The closing of one stop: everything lands in the outbox and the proofs folder first (android/SPEC inv. 7). */
class CompleteViewModel(private val graph: AppGraph, private val stopId: String, problem: Boolean, codPrefill: String) : ViewModel() {
    private val _form = MutableStateFlow(CompleteForm(if (problem) Outcome.REFUSED else Outcome.DONE))
    val form: StateFlow<CompleteForm> = _form.asStateFlow()

    val cod = TextFieldState(codPrefill)
    val note = TextFieldState()

    init {
        viewModelScope.launch { snapshotFlow { cod.text.toString() }.collect { _form.update { f -> f.copy(codError = false) } } }
    }

    val proofs = graph.proofs.forStop(stopId).stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun pick(outcome: Outcome) = _form.update { it.copy(outcome = outcome) }
    val signature = SignatureState()


    fun newCaptureFile(): File = graph.proofs.newCaptureFile()

    fun photoTaken(file: File) = processing { graph.proofs.addFromCapture(stopId, file) }

    fun scanned(pages: List<ByteArray>) = processing {
        var ok = true
        pages.forEach { ok = graph.proofs.addJpeg(stopId, "SCAN", it) && ok }
        ok
    }

    private fun processing(work: suspend () -> Boolean) {
        _form.update { it.copy(processing = it.processing + 1) }
        viewModelScope.launch {
            val ok = work()
            _form.update { it.copy(processing = it.processing - 1, imageError = !ok) }
        }
    }

    /** Returns through [done] with the result; the caller goes back on Queued. */
    fun confirm(expectsCod: Boolean, strokePx: Float, done: (ActionRepository.Result) -> Unit) {
        val f = _form.value
        if (f.busy || f.processing > 0) return
        val codText = cod.text.toString()
        val cents = if (expectsCod && f.outcome.closesAsDone && codText.isNotBlank()) {
            Money.parseCents(codText) ?: run {
                _form.update { it.copy(codError = true) }
                return
            }
        } else {
            null
        }
        _form.update { it.copy(busy = true) }
        viewModelScope.launch {
            // Stored before the close so its proofCount counts it (android/SPEC inv. 36); taken back when the close
            // does not go through, or a second tap would leave two signatures on the stop.
            val signed = signature.toBitmap(strokePx)?.let { graph.proofs.addSignature(stopId, ImageNormalizer.signaturePng(it)) }
            val result = graph.actions.closeStop(stopId, f.outcome, note.text.toString(), cents)
            if (result != ActionRepository.Result.Queued) signed?.let { graph.proofs.discard(it) }
            _form.update { it.copy(busy = false) }
            if (result == ActionRepository.Result.Queued) graph.kickSync()
            done(result)
        }
    }
}
