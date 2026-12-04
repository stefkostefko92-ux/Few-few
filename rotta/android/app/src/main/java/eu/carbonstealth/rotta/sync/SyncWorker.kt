package eu.carbonstealth.rotta.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequest
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.RottaApp
import eu.carbonstealth.rotta.notify.AndroidNotifier
import java.util.concurrent.TimeUnit

/** WorkManager entry point: one unique chain, so the order of the queues holds (android/SPEC inv. 7, 17). */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val graph = (applicationContext as RottaApp).graph
        return when (graph.sync.run()) {
            SyncEngine.Result.Done -> Result.success()
            SyncEngine.Result.RetryLater -> Result.retry()
            SyncEngine.Result.TrackingRevoked -> {
                graph.onTrackingRevoked()
                Result.success()
            }
        }
    }

    /**
     * Expedited work runs as a foreground service on Android 8–11, and that needs a notice: quiet, on a low channel,
     * gone when the round ends (android/SPEC inv. 35). From Android 12 on the system never asks for it.
     */
    override suspend fun getForegroundInfo(): ForegroundInfo {
        val ctx = AndroidNotifier.localized(applicationContext)
        applicationContext.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
            NotificationChannel(CHANNEL, ctx.getString(R.string.sync_channel), NotificationManager.IMPORTANCE_LOW),
        )
        val notice = NotificationCompat.Builder(applicationContext, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_route)
            .setContentTitle(ctx.getString(R.string.sync_notice))
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setSilent(true)
            .setOngoing(true)
            .build()
        return ForegroundInfo(NOTICE_ID, notice)
    }

    companion object {
        const val CHANNEL = "sync"
        const val NOTICE_ID = 4001
    }
}

object SyncScheduler {
    private const val NOW = "rotta-sync"
    private const val PERIODIC = "rotta-sync-periodic"

    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /**
     * After every action and every push. REPLACE, not APPEND: a round waiting in exponential backoff after a failure
     * would otherwise hold back the new work for minutes. Rounds are serialised by SyncEngine's lock and every
     * operation is idempotent by opId, so a replaced round loses nothing. [expedited]: the system runs it at once,
     * also in Doze, right after a high-priority push (android/SPEC inv. 35).
     */
    fun kick(context: Context, expedited: Boolean = false) {
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request(expedited))
    }

    /**
     * Background work (positions during a trip, the live channel's fallback): normal work that never replaces a
     * round already waiting or running — REPLACE would turn a waiting expedited round into a normal one, or restart
     * the uploads of a running one. KEEP leaves it; the round picks the new work up.
     */
    fun nudge(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.KEEP, request(expedited = false))
    }

    /** With the quota spent the work still runs, as normal work — never dropped. */
    internal fun request(expedited: Boolean): OneTimeWorkRequest {
        val builder = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(network)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        if (expedited) builder.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
        return builder.build()
    }

    fun schedulePeriodic(context: Context) {
        val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(network).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun cancelAll(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(NOW)
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
    }
}
