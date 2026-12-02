package eu.carbonstealth.rotta.ui.complete

import android.graphics.Bitmap
import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import eu.carbonstealth.rotta.ui.theme.RottaType

/** The recipient's signature as strokes in pixels of the pad; the pad writes into it directly. */
@Stable
class SignatureState {
    val strokes = mutableStateListOf<List<Offset>>()
    var size by mutableStateOf(IntSize.Zero)

    val isEmpty: Boolean get() = strokes.none { it.size > 1 }

    fun clear() = strokes.clear()

    /** Dark ink on white, as on paper (android/SPEC inv. 24). */
    fun toBitmap(strokeWidthPx: Float): Bitmap? {
        if (isEmpty || size.width <= 0 || size.height <= 0) return null
        val bitmap = createBitmap(size.width, size.height)
        val canvas = android.graphics.Canvas(bitmap)
        canvas.drawColor(android.graphics.Color.WHITE)
        val paint = Paint().apply {
            isAntiAlias = true
            color = 0xFF102030.toInt()
            style = Paint.Style.STROKE
            strokeWidth = strokeWidthPx
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        strokes.filter { it.size > 1 }.forEach { s ->
            val p = android.graphics.Path()
            p.moveTo(s[0].x, s[0].y)
            s.drop(1).forEach { p.lineTo(it.x, it.y) }
            canvas.drawPath(p, paint)
        }
        return bitmap
    }
}

@Composable
fun SignaturePad(state: SignatureState, hint: String, modifier: Modifier = Modifier) {
    Box(
        modifier.fillMaxWidth().height(140.dp).clip(RoundedCornerShape(20.dp)).background(Color(0xEBF0F6FC))
            .onSizeChanged { state.size = it }
            .semantics { contentDescription = hint }
            .pointerInput(state) {
                detectDragGestures(
                    onDragStart = { start -> state.strokes.add(listOf(start)) },
                    onDrag = { change, _ ->
                        if (state.strokes.isNotEmpty()) state.strokes[state.strokes.lastIndex] = state.strokes.last() + change.position
                    },
                )
            },
        contentAlignment = Alignment.Center,
    ) {
        if (state.isEmpty) Text(hint, style = RottaType.Caption.copy(color = Color(0x99102030)))
        Canvas(Modifier.matchParentSize()) {
            state.strokes.filter { it.size > 1 }.forEach { s ->
                val path = Path().apply {
                    moveTo(s[0].x, s[0].y)
                    s.drop(1).forEach { lineTo(it.x, it.y) }
                }
                drawPath(path, Color(0xFF102030), style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
            drawLine(Color(0x40102030), Offset(18.dp.toPx(), size.height - 22.dp.toPx()), Offset(size.width - 18.dp.toPx(), size.height - 22.dp.toPx()), 1.dp.toPx())
        }
    }
}
