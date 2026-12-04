package eu.carbonstealth.rotta.ui.hours

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.HoursRejection
import eu.carbonstealth.rotta.data.HoursRepository
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.YearMonth

/** „Ore“ (android/SPEC inv. 48): the month on screen, the actions, and the sheet's download. */
@OptIn(ExperimentalCoroutinesApi::class)
class HoursViewModel(
    private val repo: HoursRepository,
    private val state: AppState,
    private val kick: () -> Unit,
) : ViewModel() {
    private val selected = MutableStateFlow(repo.currentMonth())
    private val downloading = MutableStateFlow(false)

    val ui: StateFlow<HoursUi> = combine(
        selected,
        selected.flatMapLatest { repo.observe(it) },
        repo.observePending(),
        state.hoursRejected,
        downloading,
    ) { month, snapshot, pending, rejected, busy ->
        HoursUiBuilder.build(month, repo.currentMonth(), snapshot, pending, rejected, busy, repo.now())
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5_000),
        HoursUiBuilder.build(selected.value, selected.value, null, emptyList(), null, false, repo.now()),
    )

    /** On opening the section and on every return to the month on screen. */
    fun refresh() {
        viewModelScope.launch { repo.refresh(selected.value) }
    }

    fun previousMonth() = move(selected.value.minusMonths(1))

    fun nextMonth() {
        if (selected.value < repo.currentMonth()) move(selected.value.plusMonths(1))
    }

    private fun move(month: YearMonth) {
        selected.value = month
        refresh()
    }

    fun acknowledge() {
        viewModelScope.launch {
            if (repo.acknowledge() == HoursRepository.Result.Queued) kick()
        }
    }

    fun punch(kind: ShiftKind) {
        viewModelScope.launch {
            // A new punch is a new try: the old refusal's notice goes.
            if (repo.punch(kind) == HoursRepository.Result.Queued) {
                state.setHoursRejected(null)
                kick()
            }
        }
    }

    fun confirm(otherEmployer: Boolean, weeks: List<eu.carbonstealth.rotta.net.OtherWeekDto>) {
        viewModelScope.launch {
            if (repo.confirm(selected.value, otherEmployer, weeks) == HoursRepository.Result.Queued) answered()
        }
    }

    fun dispute(note: String) {
        viewModelScope.launch {
            if (repo.dispute(selected.value, note) == HoursRepository.Result.Queued) answered()
        }
    }

    /** A new answer about the month is a new try too. */
    private fun answered() {
        if (state.hoursRejected.value == HoursRejection.MONTH) state.setHoursRejected(null)
        kick()
    }

    fun dismissRejected() = state.setHoursRejected(null)

    /** The sheet of the month on screen; one download at a time. Null while another runs. */
    suspend fun download(): HoursRepository.Pdf? {
        if (!downloading.compareAndSet(expect = false, update = true)) return null
        try {
            return repo.downloadPdf(selected.value)
        } finally {
            downloading.value = false
        }
    }
}
