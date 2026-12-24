package eu.carbonstealth.rotta

import android.app.Application
import eu.carbonstealth.rotta.sync.SyncScheduler

class RottaApp : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
        graph.hours.sweepFiles()
        SyncScheduler.schedulePeriodic(this)
    }
}
