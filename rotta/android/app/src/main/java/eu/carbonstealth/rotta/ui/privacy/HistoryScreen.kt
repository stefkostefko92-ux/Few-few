package eu.carbonstealth.rotta.ui.privacy

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.Times
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.HistoryPositionDto
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

/** One day of the driver's own positions, as the server keeps them (android/SPEC inv. 20; server inv. 33). */
@Immutable
data class HistoryDay(val dayMs: Long, val points: List<HistoryPositionDto>, val purgeFrom: Long?)

sealed interface HistoryState {
    data object Loading : HistoryState
    data object Offline : HistoryState
    data class Ready(val days: List<HistoryDay>) : HistoryState
}

class HistoryViewModel(private val api: DriverApi) : ViewModel() {
    private val _state = MutableStateFlow<HistoryState>(HistoryState.Loading)
    val state: StateFlow<HistoryState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            _state.value = when (val r = api.history()) {
                is ApiResult.Ok -> HistoryState.Ready(group(r.value.positions))
                else -> HistoryState.Offline
            }
        }
    }

    companion object {
        fun group(points: List<HistoryPositionDto>, zone: ZoneId = ZoneId.systemDefault()): List<HistoryDay> =
            points.groupBy { Times.parse(it.recordedAt)?.let { ms -> Instant.ofEpochMilli(ms).atZone(zone).toLocalDate() } }
                .mapNotNull { (day, list) ->
                    day?.let {
                        HistoryDay(
                            dayMs = it.atStartOfDay(zone).toInstant().toEpochMilli(),
                            points = list.sortedBy { p -> p.recordedAt },
                            purgeFrom = list.mapNotNull { p -> Times.parse(p.purgeAt) }.minOrNull(),
                        )
                    }
                }
                .sortedByDescending { it.dayMs }
    }
}

@Composable
fun HistoryContent(state: HistoryState, back: () -> Unit) {
    val locale = LocalConfiguration.current.locales[0]
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp, start = 4.dp)) {
                CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), back)
                Spacer(Modifier.width(12.dp))
                Text(stringResource(R.string.history_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
            }
        }
        when (state) {
            HistoryState.Loading -> item { Message(stringResource(R.string.history_loading), Icons.History) }
            HistoryState.Offline -> item { Message(stringResource(R.string.history_offline), Icons.CloudOff) }
            is HistoryState.Ready -> {
                if (state.days.isEmpty()) item { Message(stringResource(R.string.history_empty), Icons.History) }
                items(state.days, key = { it.dayMs }) { day -> DayCard(day, locale) }
            }
        }
    }
}

@Composable
private fun DayCard(day: HistoryDay, locale: java.util.Locale) {
    var open by rememberSaveable(day.dayMs) { mutableStateOf(false) }
    val state = stringResource(if (open) R.string.state_expanded else R.string.state_collapsed)
    GlassPanel(
        Modifier.fillMaxWidth().clickable(role = Role.Button) { open = !open }.semantics { stateDescription = state },
        corner = 26.dp,
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(UiFormat.dayTitle(day.dayMs, locale), style = RottaType.BodyStrong)
                    Text(pluralStringResource(R.plurals.history_day, day.points.size, day.points.size), style = RottaType.Caption)
                    day.purgeFrom?.let { Text(stringResource(R.string.history_purge, UiFormat.date(it, locale)), style = RottaType.Caption.copy(color = Palette.AmberSoft)) }
                }
                Glyph(if (open) Icons.ExpandLess else Icons.ExpandMore, size = 24.dp, tint = Palette.TextDim)
            }
            if (open) {
                day.points.forEach { p ->
                    val time = Times.parse(p.recordedAt)?.let { UiFormat.time(it) }.orEmpty()
                    val acc = p.accuracyM?.let { " ±$it m" }.orEmpty()
                    // Five decimals (~1 m) with a dot in every language: a comma would mix with the separator.
                    val at = String.format(java.util.Locale.ROOT, "%.5f, %.5f", p.lat, p.lng)
                    Text("$time   $at$acc", style = RottaType.Caption.copy(color = Palette.TextMid))
                }
            }
        }
    }
}

@Composable
private fun Message(text: String, icon: String) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 26.dp) {
        Row(Modifier.padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(icon, size = 24.dp, tint = Palette.Ice)
            Spacer(Modifier.width(12.dp))
            Text(text, style = RottaType.Body)
        }
    }
}
