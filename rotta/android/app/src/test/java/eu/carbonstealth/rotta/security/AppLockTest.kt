package eu.carbonstealth.rotta.security

import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** android/SPEC inv. 51: the optional app lock — off by default, locks at start and after 5 minutes away. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class AppLockTest {
    private val context = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val grace = AppLockPolicy.GRACE_MS

    @Before fun clean() {
        context.getSharedPreferences("rotta_lock", 0).edit().clear().commit()
    }

    @Test fun `the pause is exactly five minutes and only counts when the lock is on`() {
        assertFalse(AppLockPolicy.lockOnReturn(true, 1_000, 1_000 + grace - 1))
        assertTrue(AppLockPolicy.lockOnReturn(true, 1_000, 1_000 + grace))
        assertFalse(AppLockPolicy.lockOnReturn(false, 1_000, 1_000 + 10 * grace))
        assertFalse("never left the app", AppLockPolicy.lockOnReturn(true, null, 10 * grace))
    }

    @Test fun `off by default, nothing is ever covered`() {
        val lock = AppLock(context)
        assertFalse(lock.enabled.value)
        assertFalse(lock.locked.value)
        lock.onBackground(0)
        lock.onForeground(10 * grace)
        assertFalse(lock.locked.value)
    }

    @Test fun `on, a short look elsewhere stays open, five minutes away locks, the phone's unlock opens`() {
        val lock = AppLock(context)
        lock.setEnabled(true)
        assertFalse("turned on inside the open app", lock.locked.value)
        lock.onBackground(0)
        lock.onForeground(grace - 1)
        assertFalse(lock.locked.value)
        lock.onBackground(100)
        lock.onForeground(100 + grace)
        assertTrue(lock.locked.value)
        lock.unlocked()
        assertFalse(lock.locked.value)
    }

    @Test fun `a cold start with the lock on starts covered, turning it off uncovers and survives restarts`() {
        AppLock(context).setEnabled(true)
        val restarted = AppLock(context)
        assertTrue(restarted.enabled.value)
        assertTrue(restarted.locked.value)
        restarted.setEnabled(false)
        assertFalse(restarted.locked.value)
        assertFalse(AppLock(context).locked.value)
    }
}
