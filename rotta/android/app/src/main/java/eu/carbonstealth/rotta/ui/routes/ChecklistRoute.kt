package eu.carbonstealth.rotta.ui.routes

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import eu.carbonstealth.rotta.AppGraph
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.ActionRepository
import eu.carbonstealth.rotta.data.ChecklistAnswer
import eu.carbonstealth.rotta.ui.AppViewModel
import eu.carbonstealth.rotta.ui.checklist.ChecklistActions
import eu.carbonstealth.rotta.ui.checklist.ChecklistContent
import eu.carbonstealth.rotta.ui.checklist.ChecklistUi
import eu.carbonstealth.rotta.ui.components.MapScreen
import kotlinx.coroutines.launch

/** The pre-trip check of one trip (android/SPEC inv. 38); [done] after it is queued or skipped. */
@Composable
fun ChecklistRoute(graph: AppGraph, app: AppViewModel, tripId: String, back: () -> Unit, done: () -> Unit) {
    val scope = rememberCoroutineScope()
    val template by app.checklist.collectAsStateWithLifecycle()
    val trip by app.trip.collectAsStateWithLifecycle()
    val t = template
    MapScreen(emptyList(), seed = 13, dim = 0.6f) {
        if (t == null) return@MapScreen
        val answers = remember(t.id) { mutableStateMapOf<String, Boolean>() }
        val notes = remember(t.id) { t.items.associate { it.id to TextFieldState() } }
        ChecklistContent(
            ChecklistUi(t.items, answers.toMap(), notes, t.required, trip?.takeIf { it.id == tripId }?.let { it.vehiclePlate ?: it.reference }),
            ChecklistActions(
                back = back,
                answer = { id, ok -> answers[id] = ok },
                confirm = {
                    scope.launch {
                        val list = t.items.mapNotNull { item ->
                            answers[item.id]?.let { ok -> ChecklistAnswer(item.id, ok, if (ok) null else notes[item.id]?.text?.toString()) }
                        }
                        when (graph.actions.submitChecklist(tripId, t.id, t.items.map { it.id }, list)) {
                            ActionRepository.Result.Queued -> {
                                graph.kickSync()
                                app.say(R.string.checklist_sent)
                                done()
                            }
                            ActionRepository.Result.AlreadyClosed -> done()
                            ActionRepository.Result.Invalid -> app.say(R.string.checklist_missing)
                        }
                    }
                },
                skip = {
                    app.skipChecklist(tripId)
                    done()
                },
            ),
        )
        MessageOverlay(app)
    }
}
