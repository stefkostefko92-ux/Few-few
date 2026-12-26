package eu.carbonstealth.rotta.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import eu.carbonstealth.rotta.ui.components.LocalReduceMotion
import eu.carbonstealth.rotta.ui.components.MapScreen
import eu.carbonstealth.rotta.ui.routes.mapStops
import eu.carbonstealth.rotta.ui.theme.DarkColors
import eu.carbonstealth.rotta.ui.theme.LightColors
import eu.carbonstealth.rotta.ui.theme.Palette
import org.junit.Before
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The real screens rendered on the JVM (Robolectric native graphics + Roborazzi), for review and for the owner.
 * `./gradlew recordRoborazziDebug` writes them to app/build/outputs/roborazzi/.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = android.app.Application::class, sdk = [36], qualifiers = "w393dp-h852dp-xxhdpi")
abstract class ShotBase(protected val tag: String, protected val demoBadge: Boolean = false, protected val dark: Boolean = false) {
    @get:Rule val compose = createComposeRule()

    /** Light is the default (android/SPEC inv. 32); the dark classes shoot the same screens at night. */
    @Before fun theme() {
        Palette.colors = if (dark) DarkColors else LightColors
    }

    protected val noop: () -> Unit = {}
    private val map = mapStops(Samples.stops)

    /**
     * [scrolls] swipes up that many times first (a swipe flings, so one is enough for the end of a screen);
     * [scrollBy] moves down exactly that far instead, for what sits in the middle.
     */
    protected fun shot(name: String, dim: Float = 0f, scrolls: Int = 0, scrollBy: Dp = 0.dp, content: @Composable () -> Unit) {
        compose.setContent {
            CompositionLocalProvider(LocalReduceMotion provides true) {
                MapScreen(map, seed = 42, dim = dim) { content() }
            }
        }
        repeat(scrolls) { compose.onNode(hasScrollAction()).performTouchInput { swipeUp() } }
        if (scrollBy > 0.dp) {
            val px = with(compose.density) { scrollBy.toPx() }
            compose.onNode(hasScrollAction()).performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, px) }
        }
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/${tag}_$name.png")
    }
}
