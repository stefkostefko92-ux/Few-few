package eu.carbonstealth.rotta.core

import eu.carbonstealth.rotta.core.PasswordRules.Problem
import org.junit.Assert.assertEquals
import org.junit.Test

/** The checks the phone makes before sending a new password (android/SPEC inv. 30; server inv. 4, 43). */
class PasswordRulesTest {
    @Test fun `twelve characters, the same twice, different from the current one`() {
        assertEquals(emptySet<Problem>(), PasswordRules.check("temp-1234", "nuova-sicura-1", "nuova-sicura-1"))
        assertEquals(setOf(Problem.TOO_SHORT), PasswordRules.check("temp", "corta-11chr", "corta-11chr"))
        assertEquals(setOf(Problem.MISMATCH), PasswordRules.check("temp", "nuova-sicura-1", "nuova-sicura-2"))
        assertEquals(setOf(Problem.SAME), PasswordRules.check("uguale-uguale", "uguale-uguale", "uguale-uguale"))
        assertEquals(setOf(Problem.CURRENT_MISSING), PasswordRules.check("", "nuova-sicura-1", "nuova-sicura-1"))
    }

    @Test fun `the server limit of 256 characters holds on the phone too`() {
        val long = "x".repeat(257)
        assertEquals(setOf(Problem.TOO_LONG), PasswordRules.check("temp", long, long))
    }

    @Test fun `spaces count, nothing is trimmed`() {
        assertEquals(emptySet<Problem>(), PasswordRules.check("temp", "   dodici   ", "   dodici   "))
    }
}
