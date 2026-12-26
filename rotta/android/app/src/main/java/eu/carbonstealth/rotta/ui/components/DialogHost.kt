package eu.carbonstealth.rotta.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.staticCompositionLocalOf

/**
 * Where a screen's in-tree dialogs are drawn (android/SPEC inv. 26). A dialog stays where it is declared, but it is
 * drawn here, over the whole screen; while one is open, [MapScreen] takes the screen under it out of the
 * accessibility tree, so TalkBack reaches only the dialog — a modal, like a platform dialog, on the glass backdrop.
 */
@Stable
class DialogHost {
    private var nextId = 0L
    private val open = mutableStateListOf<Entry>()

    private class Entry(val id: Long, val content: @Composable () -> Unit)

    val anyOpen: Boolean get() = open.isNotEmpty()

    private fun show(content: @Composable () -> Unit): Entry = Entry(nextId++, content).also { open += it }

    private fun hide(entry: Entry) {
        open.remove(entry)
    }

    /** The open dialogs, the newest on top. */
    @Composable
    internal fun Layer() {
        open.forEach { entry -> key(entry.id) { entry.content() } }
    }

    internal companion object {
        /** Registers [content] with [host] for as long as the caller stays in the composition. */
        @Composable
        fun Register(host: DialogHost, content: @Composable () -> Unit) {
            val latest = rememberUpdatedState(content)
            DisposableEffect(host) {
                val entry = host.show { latest.value() }
                onDispose { host.hide(entry) }
            }
        }
    }
}

val LocalDialogHost = staticCompositionLocalOf<DialogHost?> { null }

/** Shows [content] as a modal in the screen's [DialogHost]; without one (a bare preview) it is drawn in place. */
@Composable
fun Modal(content: @Composable () -> Unit) {
    val host = LocalDialogHost.current
    if (host == null) content() else DialogHost.Register(host, content)
}
