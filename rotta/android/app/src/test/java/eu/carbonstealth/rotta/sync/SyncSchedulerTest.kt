package eu.carbonstealth.rotta.sync

import android.app.Application
import android.app.NotificationManager
import androidx.test.core.app.ApplicationProvider
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.impl.WorkManagerImpl
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.push.RottaMessagingService
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A push only starts expedited work and returns (android/SPEC inv. 35); on Android 8–11 that work runs as a
 * foreground service with a quiet "Sincronizzazione" notice.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class SyncSchedulerTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before fun work() = WorkManagerTestInitHelper.initializeTestWorkManager(context)

    @Test fun `expedited work falls back to normal work when the quota is spent`() {
        val fast = SyncScheduler.request(expedited = true).workSpec
        assertTrue(fast.expedited)
        assertEquals(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST, fast.outOfQuotaPolicy)
        assertFalse(SyncScheduler.request(expedited = false).workSpec.expedited)
    }

    @Test fun `the sync signal from Firebase starts expedited work, nothing else`() {
        RottaMessagingService.onSignal(context, mapOf("t" to "sync"))
        val infos = WorkManager.getInstance(context).getWorkInfosForUniqueWork("rotta-sync").get()
        assertEquals(1, infos.size)
        assertEquals(WorkInfo.State.ENQUEUED, infos[0].state)
        val spec = WorkManagerImpl.getInstance(context).workDatabase.workSpecDao().getWorkSpec(infos[0].id.toString())
        assertTrue(spec!!.expedited)
    }

    @Test fun `a background nudge never replaces a waiting expedited round`() {
        val wm = WorkManager.getInstance(context)
        SyncScheduler.kick(context, expedited = true)
        val first = wm.getWorkInfosForUniqueWork("rotta-sync").get().single().id
        SyncScheduler.nudge(context)
        val after = wm.getWorkInfosForUniqueWork("rotta-sync").get()
        assertEquals(listOf(first), after.filter { !it.state.isFinished }.map { it.id })
        val spec = WorkManagerImpl.getInstance(context).workDatabase.workSpecDao().getWorkSpec(first.toString())
        assertTrue(spec!!.expedited)
    }

    @Test fun `a nudge with nothing waiting starts normal work`() {
        SyncScheduler.nudge(context)
        val info = WorkManager.getInstance(context).getWorkInfosForUniqueWork("rotta-sync").get().single()
        val spec = WorkManagerImpl.getInstance(context).workDatabase.workSpecDao().getWorkSpec(info.id.toString())
        assertFalse(spec!!.expedited)
    }

    @Test fun `any other message is ignored`() {
        RottaMessagingService.onSignal(context, mapOf("t" to "other"))
        RottaMessagingService.onSignal(context, emptyMap())
        assertTrue(WorkManager.getInstance(context).getWorkInfosForUniqueWork("rotta-sync").get().isEmpty())
    }

    @Test fun `on Android 8 to 11 the expedited round shows a quiet notice on a low channel`() = runBlocking {
        val worker = TestListenableWorkerBuilder<SyncWorker>(context).build()
        val info = worker.getForegroundInfo()
        assertEquals(SyncWorker.NOTICE_ID, info.notificationId)
        assertEquals(SyncWorker.CHANNEL, info.notification.channelId)
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(SyncWorker.CHANNEL)
        assertNotNull(channel)
        assertEquals(NotificationManager.IMPORTANCE_LOW, channel.importance)
        assertEquals(context.getString(R.string.sync_channel), channel.name)
    }
}
