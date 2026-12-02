package eu.carbonstealth.rotta.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** android/SPEC inv. 1: only the code travels in the QR, never a server address. */
class ActivationCodeTest {
    private val code = "0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.AbCdEfGhIjKlMnOpQrSt_-"

    @Test fun `QR with the rotta1 prefix yields the code`() {
        assertEquals(code, ActivationCode.fromQr("rotta1:$code"))
    }

    @Test fun `QR without the prefix is refused`() {
        assertNull(ActivationCode.fromQr(code))
        assertNull(ActivationCode.fromQr("https://evil.example/activate?c=$code"))
    }

    @Test fun `QR that tries to carry a server address is refused`() {
        assertNull(ActivationCode.fromQr("rotta1:$code@evil.example"))
        assertNull(ActivationCode.fromQr("rotta1:https://evil.example/$code"))
    }

    @Test fun `typed code tolerates spaces and line breaks`() {
        assertEquals(code, ActivationCode.fromTyped("  0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.\nAbCdEfGhIjKl MnOpQrSt_-  "))
    }

    @Test fun `typed code with the QR prefix is also accepted`() {
        assertEquals(code, ActivationCode.fromTyped("rotta1:$code"))
    }

    @Test fun `malformed codes are refused before the network`() {
        assertNull(ActivationCode.fromTyped(""))
        assertNull(ActivationCode.fromTyped("not-a-code"))
        assertNull(ActivationCode.fromTyped("0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.short"))
        assertNull(ActivationCode.fromTyped("0b6f8a52-3c1d-4e8f-9a7b-1c2d3e4f5a6b.AbCdEfGhIjKlMnOpQrSt+/"))
        assertNull(ActivationCode.fromTyped("x".repeat(500)))
    }
}
