package eu.carbonstealth.rotta.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.MessageEntity
import eu.carbonstealth.rotta.ui.components.CircleGlassButton
import eu.carbonstealth.rotta.ui.components.LocalReduceMotion
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** One bubble: who wrote it, the text, the time and — for the driver's own — where it is (android/SPEC inv. 33). */
@Immutable
data class ChatBubble(
    val id: Long,
    val fromDriver: Boolean,
    val body: String,
    val time: String,
    val state: String,
    val readByOffice: Boolean,
)

@Immutable
data class ChatUi(val bubbles: List<ChatBubble>, val companyName: String, val tooLong: Boolean)

class ChatActions(val back: () -> Unit, val send: () -> Unit, val retry: (Long) -> Unit)

@Composable
fun ChatContent(ui: ChatUi, text: TextFieldState, actions: ChatActions) {
    val list = rememberLazyListState()
    val reduce = LocalReduceMotion.current
    LaunchedEffect(ui.bubbles.size) {
        if (ui.bubbles.isNotEmpty()) {
            if (reduce) list.scrollToItem(ui.bubbles.lastIndex) else list.animateScrollToItem(ui.bubbles.lastIndex)
        }
    }
    Column(Modifier.fillMaxSize().imePadding()) {
        Row(Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            CircleGlassButton(Icons.ArrowBack, stringResource(R.string.back), actions.back)
            Spacer(Modifier.size(12.dp))
            Column {
                Text(stringResource(R.string.chat_title), style = RottaType.Headline, modifier = Modifier.semantics { heading() })
                if (ui.companyName.isNotBlank()) Text(ui.companyName, style = RottaType.Caption)
            }
        }
        LazyColumn(
            state = list,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        ) {
            if (ui.bubbles.isEmpty()) {
                item {
                    GlassPanel(Modifier.fillMaxWidth(), corner = 24.dp) {
                        Text(stringResource(R.string.chat_empty), style = RottaType.Body, modifier = Modifier.padding(18.dp))
                    }
                }
            }
            items(ui.bubbles, key = { it.id }) { b -> Bubble(b, actions.retry) }
            item { Text(stringResource(R.string.chat_retention), style = RottaType.Caption, modifier = Modifier.padding(top = 4.dp)) }
        }
        Composer(text, ui.tooLong, actions.send)
    }
}

@Composable
private fun Bubble(b: ChatBubble, retry: (Long) -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = if (b.fromDriver) Alignment.CenterEnd else Alignment.CenterStart) {
        Column(horizontalAlignment = if (b.fromDriver) Alignment.End else Alignment.Start, modifier = Modifier.widthIn(max = 320.dp)) {
            if (b.fromDriver) {
                Text(
                    b.body,
                    style = RottaType.Body.copy(color = Palette.OnPrimary),
                    modifier = Modifier.clip(RoundedCornerShape(22.dp, 22.dp, 6.dp, 22.dp))
                        .background(Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)))
                        .padding(horizontal = 16.dp, vertical = 11.dp),
                )
            } else {
                GlassPanel(corner = 22.dp) {
                    Text(b.body, style = RottaType.Body.copy(color = Palette.Text), modifier = Modifier.padding(horizontal = 16.dp, vertical = 11.dp))
                }
            }
            Status(b, retry)
        }
    }
}

@Composable
private fun Status(b: ChatBubble, retry: (Long) -> Unit) {
    val failed = b.fromDriver && b.state == MessageEntity.FAILED
    val failedText = stringResource(R.string.chat_failed)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.padding(top = 3.dp, start = 6.dp, end = 6.dp).heightIn(min = if (failed) 48.dp else 0.dp)
            .then(if (failed) Modifier.clickable(role = Role.Button) { retry(b.id) }.semantics { contentDescription = failedText } else Modifier),
    ) {
        Text(b.time, style = RottaType.Caption)
        if (!b.fromDriver) return@Row
        when {
            failed -> {
                Glyph(Icons.Error, size = 16.dp, tint = Palette.Danger)
                Text(failedText, style = RottaType.Caption.copy(color = Palette.Danger))
            }
            b.state == MessageEntity.PENDING -> {
                Glyph(Icons.Schedule, size = 16.dp, tint = Palette.TextDim)
                Text(stringResource(R.string.chat_pending), style = RottaType.Caption)
            }
            b.readByOffice -> {
                Glyph(Icons.DoneAll, size = 16.dp, tint = Palette.Ice)
                Text(stringResource(R.string.chat_read), style = RottaType.Caption)
            }
            // A word next to the tick: TalkBack reads the state, not a silent icon (android/SPEC inv. 26).
            else -> {
                Glyph(Icons.Check, size = 16.dp, tint = Palette.TextDim)
                Text(stringResource(R.string.chat_sent), style = RottaType.Caption)
            }
        }
    }
}

@Composable
private fun Composer(text: TextFieldState, tooLong: Boolean, send: () -> Unit) {
    val label = stringResource(R.string.chat_placeholder)
    Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp, top = 4.dp)) {
        if (tooLong) Text(stringResource(R.string.chat_too_long), style = RottaType.Caption.copy(color = Palette.Danger), modifier = Modifier.padding(start = 12.dp, bottom = 4.dp))
        GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp) {
            Row(Modifier.padding(start = 16.dp, end = 6.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f).padding(vertical = 10.dp)) {
                    if (text.text.isEmpty()) Text(label, style = RottaType.Body.copy(color = Palette.TextDim))
                    BasicTextField(
                        state = text,
                        inputTransformation = InputTransformation.maxLengthTrim(2000),
                        textStyle = RottaType.Body.copy(color = Palette.Text),
                        cursorBrush = SolidColor(Palette.Focus),
                        lineLimits = TextFieldLineLimits.MultiLine(maxHeightInLines = 5),
                        modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
                    )
                }
                val sendLabel = stringResource(R.string.chat_send)
                Box(
                    Modifier.size(48.dp).clip(CircleShape)
                        .background(Brush.verticalGradient(listOf(Palette.SkyTop, Palette.Sky)))
                        .clickable(role = Role.Button, onClick = send)
                        .semantics { contentDescription = sendLabel },
                    contentAlignment = Alignment.Center,
                ) {
                    Glyph(Icons.Send, size = 22.dp, tint = Palette.OnPrimary)
                }
            }
        }
    }
}
