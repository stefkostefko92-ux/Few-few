package eu.carbonstealth.rotta.ui.theme

import android.graphics.BlurMaskFilter
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.clearAndSetSemantics
import kotlin.math.max
import kotlin.random.Random

/** A stop on the backdrop: normalised position comes from its coordinates, or a stable layout without them. */
@Immutable
data class MapStop(val lat: Double?, val lng: Double?, val done: Boolean, val next: Boolean)

/**
 * The night map behind the glass, drawn on a Canvas (never SVG): city blocks, a river, parks, roads and the
 * route through the trip's stops. Decorative for TalkBack. [seed] keeps the same trip on the same streets.
 */
@Composable
fun RouteMap(stops: List<MapStop>, seed: Int, modifier: Modifier = Modifier, dim: Float = 0f, animate: Boolean = true) {
    val pulse = if (animate) {
        val t = rememberInfiniteTransition(label = "pulse")
        val v by t.animateFloat(0f, 1f, infiniteRepeatable(tween(2_400, easing = LinearEasing), RepeatMode.Restart), label = "halo")
        v
    } else {
        0.35f
    }
    Canvas(modifier.clearAndSetSemantics { }) {
        drawRect(Brush.verticalGradient(listOf(Palette.Night, Palette.NightDeep)))
        drawCity(seed)
        drawRoute(layout(stops, size, seed), stops, pulse)
        if (dim > 0f) drawRect(Palette.NightDeep.copy(alpha = dim.coerceIn(0f, 0.9f)))
    }
}

private fun DrawScope.drawCity(seed: Int) {
    val rnd = Random(seed)
    val cell = max(size.width / 9f, 36f)
    val gap = cell * 0.12f
    // Blocks of uneven size and tone, slightly offset row by row: a city seen at night, not a grid.
    var y = -cell * rnd.nextFloat()
    while (y < size.height) {
        var x = -cell * rnd.nextFloat()
        val rowH = cell * (0.55f + rnd.nextFloat() * 0.9f)
        while (x < size.width) {
            val w = cell * (0.5f + rnd.nextFloat() * 1.3f)
            val park = rnd.nextFloat() < 0.06f
            val tone = if (park) Palette.Park else if (rnd.nextFloat() < 0.5f) Palette.Block else Palette.BlockSoft
            val alpha = if (park) 0.9f else 0.55f + rnd.nextFloat() * 0.35f
            drawRoundRect(tone.copy(alpha = alpha), Offset(x + gap / 2, y + gap / 2), Size(w - gap, rowH - gap), CornerRadius(gap))
            x += w
        }
        y += rowH
    }
    // The river over the blocks, with a darker bank.
    val river = Path().apply {
        moveTo(-40f, size.height * 0.62f)
        cubicTo(size.width * 0.28f, size.height * 0.52f, size.width * 0.6f, size.height * 0.78f, size.width + 40f, size.height * 0.66f)
    }
    drawPath(river, Palette.NightDeep.copy(alpha = 0.8f), style = Stroke(width = cell * 1.25f, cap = StrokeCap.Round))
    drawPath(river, Palette.Water, style = Stroke(width = cell * 0.95f, cap = StrokeCap.Round))
    // Arterials and a ring road.
    repeat(3) { i ->
        val p = Path().apply {
            val y0 = size.height * (0.12f + 0.3f * i + rnd.nextFloat() * 0.08f)
            moveTo(-20f, y0)
            quadraticTo(size.width * 0.5f, y0 + (rnd.nextFloat() - 0.5f) * cell * 2.5f, size.width + 20f, y0 + (rnd.nextFloat() - 0.5f) * cell)
        }
        drawPath(p, Palette.RoadMajor.copy(alpha = 0.85f), style = Stroke(width = gap * 1.6f, cap = StrokeCap.Round))
    }
    repeat(2) {
        val diag = Path().apply {
            moveTo(size.width * (0.05f + rnd.nextFloat() * 0.35f), -20f)
            lineTo(size.width * (0.55f + rnd.nextFloat() * 0.4f), size.height + 20f)
        }
        drawPath(diag, Palette.Road, style = Stroke(width = gap * 1.1f, cap = StrokeCap.Round))
    }
}

/** Stops in the upper half of the screen, where the map is not covered by the glass slabs. */
internal fun layout(stops: List<MapStop>, size: Size, seed: Int): List<Offset> {
    if (stops.isEmpty()) return emptyList()
    // The band between the tracking capsule and the next-stop slab on the Today screen.
    val left = size.width * 0.12f
    val right = size.width * 0.88f
    val top = size.height * 0.19f
    val bottom = size.height * 0.37f
    val known = stops.filter { it.lat != null && it.lng != null }
    if (known.size == stops.size && known.size >= 2) {
        val minLat = known.minOf { it.lat ?: 0.0 }
        val maxLat = known.maxOf { it.lat ?: 0.0 }
        val minLng = known.minOf { it.lng ?: 0.0 }
        val maxLng = known.maxOf { it.lng ?: 0.0 }
        val spanLat = (maxLat - minLat).takeIf { it > 1e-6 } ?: 1.0
        val spanLng = (maxLng - minLng).takeIf { it > 1e-6 } ?: 1.0
        return stops.map {
            val fx = (((it.lng ?: 0.0) - minLng) / spanLng).toFloat()
            val fy = (1 - ((it.lat ?: 0.0) - minLat) / spanLat).toFloat()
            Offset(left + (right - left) * fx, top + (bottom - top) * fy)
        }
    }
    val rnd = Random(seed * 31 + stops.size)
    return stops.indices.map { i ->
        val f = if (stops.size == 1) 0.5f else i / (stops.size - 1f)
        val wave = if (i % 2 == 0) 0.2f else 0.8f
        Offset(left + (right - left) * (0.15f + 0.7f * wave + (rnd.nextFloat() - 0.5f) * 0.15f), bottom - (bottom - top) * f)
    }
}

private fun DrawScope.drawRoute(points: List<Offset>, stops: List<MapStop>, pulse: Float) {
    if (points.isEmpty()) return
    val path = Path().apply {
        moveTo(points[0].x, points[0].y)
        for (i in 1 until points.size) {
            val a = points[i - 1]
            val b = points[i]
            val mid = Offset((a.x + b.x) / 2, (a.y + b.y) / 2)
            quadraticTo(a.x, a.y, mid.x, mid.y)
            if (i == points.lastIndex) lineTo(b.x, b.y)
        }
    }
    val unit = size.minDimension / 100f
    drawIntoCanvas { canvas ->
        val glow = android.graphics.Paint().apply {
            isAntiAlias = true
            style = android.graphics.Paint.Style.STROKE
            strokeWidth = unit * 3.2f
            strokeCap = android.graphics.Paint.Cap.ROUND
            color = Palette.Amber.copy(alpha = 0.55f).toArgb()
            maskFilter = BlurMaskFilter(unit * 3f, BlurMaskFilter.Blur.NORMAL)
        }
        canvas.nativeCanvas.drawPath(path.asAndroidPath(), glow)
    }
    drawPath(path, Palette.Amber, style = Stroke(width = unit * 1.1f, cap = StrokeCap.Round))
    points.forEachIndexed { i, p ->
        val s = stops[i]
        when {
            s.next -> {
                drawCircle(Palette.Amber.copy(alpha = 0.35f * (1 - pulse)), radius = unit * (3f + 6f * pulse), center = p)
                drawCircle(Palette.Amber, radius = unit * 2.4f, center = p)
                drawCircle(Palette.Night, radius = unit * 1f, center = p)
            }
            s.done -> drawCircle(Palette.Sky, radius = unit * 1.6f, center = p)
            else -> {
                drawCircle(Palette.Night, radius = unit * 1.7f, center = p)
                drawCircle(Palette.Text.copy(alpha = 0.85f), radius = unit * 1.7f, center = p, style = Stroke(unit * 0.6f))
            }
        }
    }
    drawRect(Brush.verticalGradient(listOf(Color.Transparent, Palette.NightDeep.copy(alpha = 0.55f)), startY = size.height * 0.5f))
}
