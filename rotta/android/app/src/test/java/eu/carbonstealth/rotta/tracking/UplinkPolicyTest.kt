package eu.carbonstealth.rotta.tracking

import eu.carbonstealth.rotta.tracking.UplinkPolicy.Effect
import eu.carbonstealth.rotta.tracking.UplinkPolicy.Outcome
import eu.carbonstealth.rotta.net.ApiResult
import org.junit.Assert.assertEquals
import org.junit.Test

/** android/SPEC inv. 17–18: what each server answer does to the queue. */
class UplinkPolicyTest {
    @Test fun `accepted or rejected positions both leave the phone`() {
        assertEquals(Effect.DeleteStep, UplinkPolicy.decide(Outcome.Ok))
    }

    @Test fun `no session drops the whole local session and carries on`() {
        assertEquals(Effect.DeleteSession, UplinkPolicy.decide(Outcome.Conflict("NO_SESSION")))
        assertEquals(Effect.DeleteSession, UplinkPolicy.decide(Outcome.NotFound))
    }

    @Test fun `tracking not authorized wipes every pending position and stops the service`() {
        assertEquals(Effect.WipeAndStop, UplinkPolicy.decide(Outcome.Conflict("TRACKING_NOT_AUTHORIZED")))
    }

    @Test fun `network trouble and server errors keep everything for later`() {
        assertEquals(Effect.RetryLater, UplinkPolicy.decide(Outcome.Network))
        assertEquals(Effect.RetryLater, UplinkPolicy.decide(Outcome.Server))
    }

    @Test fun `a bad request is never retried forever`() {
        assertEquals(Effect.DeleteStep, UplinkPolicy.decide(Outcome.BadRequest))
    }

    @Test fun `only an answer about the request itself drops positions, a refusal that may pass keeps them`() {
        for (code in listOf(400, 413, 422)) {
            assertEquals("$code", Outcome.BadRequest, TrackingRepository.outcomeOf(ApiResult.Failure(code, null)))
        }
        for (code in listOf(401, 402, 403, 408, 423, 425, 429, 500, 503)) {
            assertEquals("$code", Outcome.Server, TrackingRepository.outcomeOf(ApiResult.Failure(code, null)))
        }
        assertEquals(Outcome.NotFound, TrackingRepository.outcomeOf(ApiResult.Failure(404, null)))
        assertEquals(Outcome.Conflict("NO_SESSION"), TrackingRepository.outcomeOf(ApiResult.Failure(409, "NO_SESSION")))
    }

    @Test fun `an unknown conflict is not retried forever either`() {
        assertEquals(Effect.DeleteStep, UplinkPolicy.decide(Outcome.Conflict("SOMETHING_NEW")))
    }
}
