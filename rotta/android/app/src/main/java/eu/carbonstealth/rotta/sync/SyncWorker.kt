package eu.carbonstealth.rotta.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import eu.carbonstealth.rotta.RottaApp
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
}

object SyncScheduler {
    private const val NOW = "rotta-sync"
    private const val PERIODIC = "rotta-sync-periodic"

    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /**
     * After every action. REPLACE, not APPEND: a round waiting in exponential backoff after a failure would
     * otherwise hold back the new work for minutes. Rounds are serialised by SyncEngine's lock and every operation
     * is idempotent by opId, so a replaced round loses nothing.
     */
    fun kick(context: Context) {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(network)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, request)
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
