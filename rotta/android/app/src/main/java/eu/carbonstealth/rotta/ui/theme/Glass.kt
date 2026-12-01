package eu.carbonstealth.rotta.ui.theme

import android.graphics.BlurMaskFilter
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.blur.HazeBlurStyle
import dev.chrisbanes.haze.blur.hazeBlur

/** The backdrop that glass blurs; provided by the screen scaffold over the route map. */
val LocalBackdrop = compositionLocalOf<HazeState?> { null }

/** Real backdrop blur where the platform has RenderEffect (API 31+); a denser tint below. */
private val GlassBlur = HazeBlurStyle {
    blurRadius(24.dp)
    noiseFactor(0f)
    backgroundColor(Palette.Night)
}

private val GlassFill = Brush.linearGradient(
    0f to Color.White.copy(alpha = 0.20f),
    0.46f to Color.White.copy(alpha = 0.07f),
    1f to Color.White.copy(alpha = 0.11f),
    start = Offset.Zero,
    end = Offset(260f, 620f),
)

private val GlassFillOpaque = Brush.linearGradient(
    0f to Color(0xFF2A4054).copy(alpha = 0.94f),
    0.46f to Color(0xFF16293A).copy(alpha = 0.94f),
    1f to Color(0xFF1C3144).copy(alpha = 0.94f),
    start = Offset.Zero,
    end = Offset(260f, 620f),
)

/**
 * Liquid glass: soft drop shadow outside the shape, blurred backdrop, a white gradient fill, a hairline rim,
 * a specular top edge and a sheen in the top-left corner.
 */
fun Modifier.glass(shape: Shape, backdrop: HazeState?, sheen: Boolean = false, shadow: Dp = 22.dp): Modifier {
    val haze = backdrop?.takeIf { Build.VERSION.SDK_INT >= Build.VERSION_CODES.S }
    return this
        .glassShadow(shape, shadow)
        .clip(shape)
        .then(if (haze != null) Modifier.hazeBlur(HazeInput.Sources(haze), GlassBlur) else Modifier)
        .background(if (haze != null) GlassFill else GlassFillOpaque)
        .border(1.dp, Color.White.copy(alpha = 0.26f), shape)
        .drawWithContent {
            drawContent()
            if (sheen) {
                drawRect(
                    Brush.radialGradient(
                        listOf(Color.White.copy(alpha = 0.22f), Color.Transparent),
                        center = Offset(size.width * 0.12f, 0f),
                        radius = size.width * 0.75f,
                    ),
                )
            }
            drawLine(
                Brush.horizontalGradient(
                    listOf(Color.Transparent, Color.White.copy(alpha = 0.55f), Color.White.copy(alpha = 0.55f), Color.Transparent),
                ),
                start = Offset(size.height.coerceAtMost(size.width) * 0.25f, 1.5f),
                end = Offset(size.width - size.height.coerceAtMost(size.width) * 0.25f, 1.5f),
                strokeWidth = 1.5f,
            )
        }
}

/** The shadow is drawn only outside the shape, so it never darkens the glass itself. */
private fun Modifier.glassShadow(shape: Shape, radius: Dp): Modifier = drawBehind {
    if (radius.value <= 0f) return@drawBehind
    val outline = shape.createOutline(size, layoutDirection, this)
    val path = Path().apply {
        when (outline) {
            is Outline.Rectangle -> addRect(outline.rect)
            is Outline.Rounded -> addRoundRect(outline.roundRect)
            is Outline.Generic -> addPath(outline.path)
        }
    }
    val r = radius.toPx()
    clipPath(path, ClipOp.Difference) {
        drawIntoCanvas { canvas ->
            val paint = android.graphics.Paint().apply {
                isAntiAlias = true
                color = Color(0xFF020810).copy(alpha = 0.55f).toArgb()
                maskFilter = BlurMaskFilter(r, BlurMaskFilter.Blur.NORMAL)
            }
            val dy = r * 0.45f
            val bounds = outline.bounds
            canvas.nativeCanvas.drawRoundRect(
                bounds.left, bounds.top + dy, bounds.right, bounds.bottom + dy,
                r, r, paint,
            )
        }
    }
}

@Composable
fun GlassPanel(
    modifier: Modifier = Modifier,
    corner: Dp = 28.dp,
    sheen: Boolean = false,
    content: @Composable BoxScope.() -> Unit,
) {
    val shape = remember(corner) { RoundedCornerShape(corner) }
    Box(modifier.glass(shape, LocalBackdrop.current, sheen), content = content)
}
