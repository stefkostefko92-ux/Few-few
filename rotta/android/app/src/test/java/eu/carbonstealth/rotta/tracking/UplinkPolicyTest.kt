package eu.carbonstealth.rotta.tracking

import eu.carbonstealth.rotta.tracking.UplinkPolicy.Effect
import eu.carbonstealth.rotta.tracking.UplinkPolicy.Outcome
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

    @Test fun `an unknown conflict is not retried forever either`() {
        assertEquals(Effect.DeleteStep, UplinkPolicy.decide(Outcome.Conflict("SOMETHING_NEW")))
    }
}
