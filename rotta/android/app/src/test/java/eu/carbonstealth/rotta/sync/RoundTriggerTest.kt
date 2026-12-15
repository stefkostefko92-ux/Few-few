package eu.carbonstealth.rotta.sync

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

/** A live signal runs the round in the app, without WorkManager; a burst of signals is one round more (android/SPEC inv. 44). */
@OptIn(ExperimentalCoroutinesApi::class)
class RoundTriggerTest {
    @Test fun `signals during a round add one round, not one per signal`() = runTest {
        val scope = TestScope(StandardTestDispatcher(testScheduler))
        var rounds = 0
        val gate = CompletableDeferred<Unit>()
        val results = mutableListOf<SyncEngine.Result?>()
        val trigger = RoundTrigger(scope, round = {
            rounds++
            if (rounds == 1) gate.await()
            SyncEngine.Result.Done
        }, after = { results += it })
        trigger.fire()
        scope.advanceUntilIdle()
        repeat(5) { trigger.fire() }
        gate.complete(Unit)
        scope.advanceUntilIdle()
        assertEquals(2, rounds)
        assertEquals(listOf<SyncEngine.Result?>(SyncEngine.Result.Done, SyncEngine.Result.Done), results)
        trigger.close()
    }

    @Test fun `a failing round reports null, so the caller falls back to WorkManager`() = runTest {
        val scope = TestScope(StandardTestDispatcher(testScheduler))
        val results = mutableListOf<SyncEngine.Result?>()
        val trigger = RoundTrigger(scope, round = { error("offline") }, after = { results += it })
        trigger.fire()
        scope.advanceUntilIdle()
        assertEquals(listOf<SyncEngine.Result?>(null), results)
        trigger.fire()
        scope.advanceUntilIdle()
        assertEquals(2, results.size)
        trigger.close()
    }

    @Test fun `a fallback that throws does not stop later signals`() = runTest {
        val scope = TestScope(StandardTestDispatcher(testScheduler))
        var rounds = 0
        val trigger = RoundTrigger(scope, round = { rounds++; SyncEngine.Result.RetryLater }, after = { error("WorkManager not ready") })
        trigger.fire()
        scope.advanceUntilIdle()
        trigger.fire()
        scope.advanceUntilIdle()
        assertEquals(2, rounds)
        trigger.close()
    }
}
