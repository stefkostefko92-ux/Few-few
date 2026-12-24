package eu.carbonstealth.rotta.ui.chat

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import eu.carbonstealth.rotta.data.AppState
import eu.carbonstealth.rotta.data.ChatRepository
import eu.carbonstealth.rotta.data.MessageEntity
import eu.carbonstealth.rotta.ui.UiFormat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** The chat screen: the messages, the composer, and "seen" while it is open (android/SPEC inv. 33). */
class ChatViewModel(private val chat: ChatRepository, private val state: AppState, private val kickSync: () -> Unit) : ViewModel() {
    val text = TextFieldState()
    private val tooLong = MutableStateFlow(false)

    val ui: StateFlow<ChatUi> = combine(chat.messages, state.identity, tooLong) { list, id, long ->
        list.lastOrNull { !it.fromDriver }?.let { state.setChatSeen(it.createdAt) }
        ChatUi(list.map(::bubble), id?.companyName.orEmpty(), long)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), ChatUi(emptyList(), "", tooLong = false))

    private fun bubble(m: MessageEntity) = ChatBubble(
        id = m.localId,
        fromDriver = m.fromDriver,
        body = m.body,
        time = UiFormat.time(m.createdAt),
        state = m.state,
        readByOffice = m.readByOfficeAt != null,
    )

    fun send() {
        val body = text.text.toString()
        viewModelScope.launch {
            when (chat.send(body)) {
                ChatRepository.Send.Queued -> {
                    text.clearText()
                    tooLong.value = false
                    kickSync()
                }
                ChatRepository.Send.TooLong -> tooLong.value = true
                ChatRepository.Send.Empty -> Unit
            }
        }
    }

    fun retry(localId: Long) {
        viewModelScope.launch {
            chat.retry(localId)
            kickSync()
        }
    }
}
