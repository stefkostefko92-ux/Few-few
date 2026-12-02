package eu.carbonstealth.rotta.data

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import eu.carbonstealth.rotta.ui.theme.ThemeMode
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** „Aspetto“ (android/SPEC inv. 32): light by default; the choice is the phone's and survives sign-out. */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class ThemeStateTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test fun `light by default, the choice survives sign-out and a restart`() {
        val state = AppState(context).also { it.clear() }
        state.setTheme(ThemeMode.LIGHT)
        assertEquals(ThemeMode.LIGHT, AppState(context).theme.value)

        state.setTheme(ThemeMode.DARK)
        state.clear()
        assertEquals("sign-out keeps it", ThemeMode.DARK, state.theme.value)
        assertEquals("a new process reads it", ThemeMode.DARK, AppState(context).theme.value)

        state.setTheme(ThemeMode.SYSTEM)
        assertEquals(ThemeMode.SYSTEM, AppState(context).theme.value)
    }

    @Test fun `an unknown stored value falls back to light`() {
        assertEquals(ThemeMode.LIGHT, ThemeMode.of("NEON"))
        assertEquals(ThemeMode.LIGHT, ThemeMode.of(null))
    }
}
