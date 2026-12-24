package eu.carbonstealth.rotta.data

import android.content.Context
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.data.Fixtures.Companion.stopJson
import eu.carbonstealth.rotta.data.Fixtures.Companion.tripsJson
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Email and password login and the forced change of the temporary password (android/SPEC inv. 29–31). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class AccountTest {
    private val f = Fixtures()

    @After fun close() = f.close()

    private fun loginOk(mustChange: Boolean, driverId: String = "drv-1") = json(
        200,
        """{"accessToken":"A1","refreshToken":"R1","deviceId":"dev-9","mustChangePassword":$mustChange,
           "driver":{"id":"$driverId","firstName":"Mario","lastName":"Rossi","locale":"it"},
           "company":{"id":"c1","name":"Trasporti Esempio"}}""",
    )

    private fun prefsText(): String =
        f.context.getSharedPreferences("rotta_state", Context.MODE_PRIVATE).all.values.joinToString("|")

    @Test fun `login sends the trimmed lower-case email and keeps the temporary password only in memory`() = runTest {
        f.server.on("POST /login", loginOk(mustChange = true))
        assertEquals(DeviceSession.Login.Ok, f.device.login("  Mario.Rossi@Esempio.IT ", "k7qm-2hxp-9rtw-4fjd", "Pixel 9"))

        val sent = Json.parseToJsonElement(f.server.sent("POST /login").single().body!!.utf8()).jsonObject
        assertEquals("mario.rossi@esempio.it", sent["email"]?.jsonPrimitive?.content)
        assertEquals("Pixel 9", sent["label"]?.jsonPrimitive?.content)
        assertEquals("drv-1", f.state.identity.value?.driverId)
        assertTrue(f.state.mustChangePassword.value)
        assertEquals("k7qm-2hxp-9rtw-4fjd", f.device.pendingPassword)
        assertFalse("the password never reaches the disk", prefsText().contains("k7qm"))
        assertEquals("R1", f.vault.token)
    }

    @Test fun `a changed password needs no change screen`() = runTest {
        f.server.on("POST /login", loginOk(mustChange = false))
        assertEquals(DeviceSession.Login.Ok, f.device.login("mario@esempio.it", "la-mia-password", null))
        assertFalse(f.state.mustChangePassword.value)
        assertNull("no reason to keep it", f.device.pendingPassword)
    }

    @Test fun `server answers map to what the driver can do about them`() = runTest {
        f.server.on("POST /login", json(401, """{"error":"INVALID_CREDENTIALS"}"""))
        assertEquals(DeviceSession.Login.InvalidCredentials, f.device.login("a@b.it", "x", null))
        f.server.on("POST /login", json(403, """{"error":"NO_DRIVER_ACCESS"}"""))
        assertEquals(DeviceSession.Login.NoDriverAccess, f.device.login("a@b.it", "x", null))
        f.server.on("POST /login", json(429, """{"error":"RATE_LIMITED"}"""))
        assertEquals(DeviceSession.Login.RateLimited, f.device.login("a@b.it", "x", null))
        f.server.on("POST /login", json(500, """{"error":"INTERNAL"}"""))
        assertEquals(DeviceSession.Login.Failed, f.device.login("a@b.it", "x", null))
        assertNull(f.state.identity.value)
    }

    @Test fun `an empty email or password never reaches the network`() = runTest {
        assertEquals(DeviceSession.Login.InvalidCredentials, f.device.login("  ", "x", null))
        assertEquals(DeviceSession.Login.InvalidCredentials, f.device.login("a@b.it", "", null))
        assertTrue(f.server.sent("POST /login").isEmpty())
    }

    @Test fun `no network is Offline`() = runTest {
        f.server.close()
        assertEquals(DeviceSession.Login.Offline, f.device.login("a@b.it", "x", null))
    }

    @Test fun `another driver after a revocation starts clean, like with the QR code`() = runTest {
        f.identify("drv-1")
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(stopJson("S1", 1))))
        f.trips.pull()
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        f.device.onRevoked(now = 1_000L)
        assertEquals(1, f.db.outbox().pendingCount())
        f.server.on("POST /login", loginOk(mustChange = false, driverId = "drv-2"))
        f.device.login("ana@esempio.it", "la-sua-password", null)
        assertEquals(0, f.db.outbox().pendingCount())
    }

    @Test fun `the change clears the flag and the password, then sync runs again`() = runTest {
        f.server.on("POST /login", loginOk(mustChange = true))
        f.device.login("mario@esempio.it", "k7qm-2hxp-9rtw-4fjd", null)
        f.server.on("POST /password", json(200, """{"ok":true}"""))
        assertEquals(DeviceSession.PasswordChange.Ok, f.device.changePassword("k7qm-2hxp-9rtw-4fjd", "la-mia-password-sicura"))

        val req = f.server.sent("POST /password").single()
        assertEquals("Bearer A1", req.headers["Authorization"])
        val body = Json.parseToJsonElement(req.body!!.utf8()).jsonObject
        assertEquals("k7qm-2hxp-9rtw-4fjd", body["currentPassword"]?.jsonPrimitive?.content)
        assertEquals("la-mia-password-sicura", body["newPassword"]?.jsonPrimitive?.content)
        assertFalse(f.state.mustChangePassword.value)
        assertNull(f.device.pendingPassword)
    }

    @Test fun `a wrong current password is a 403 that keeps the phone signed in`() = runTest {
        f.server.on("POST /login", loginOk(mustChange = true))
        f.device.login("mario@esempio.it", "k7qm-2hxp-9rtw-4fjd", null)
        f.server.on("POST /password", json(403, """{"error":"REAUTH_FAILED"}"""))
        assertEquals(DeviceSession.PasswordChange.WrongCurrent, f.device.changePassword("sbagliata", "la-mia-password-sicura"))
        f.server.on("POST /password", json(400, """{"error":"SAME_PASSWORD"}"""))
        assertEquals(DeviceSession.PasswordChange.Same, f.device.changePassword("x", "x"))
        assertTrue(f.state.mustChangePassword.value)
        assertEquals("drv-1", f.state.identity.value?.driverId)
        assertEquals(0, f.revokedCalls)
    }

    @Test fun `PASSWORD_CHANGE_REQUIRED from any call raises the flag and sync waits for the change`() = runTest {
        f.identify("drv-1")
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(403, """{"error":"PASSWORD_CHANGE_REQUIRED"}"""))
        f.trips.pull()
        assertTrue(f.state.mustChangePassword.value)

        f.sync.run()
        assertEquals("no second call while the flag is up", 1, f.server.sent("GET /trips").size)
    }

    /** Server inv. 46 / F5: a 403 PASSWORD_CHANGE_REQUIRED in the middle of a round is "later", never "rejected". */
    @Test fun `a change required mid-sync keeps every action and proof`() = runTest {
        f.identify("drv-1")
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /trips", json(200, tripsJson(stopJson("S1", 1))))
        f.trips.pull()
        f.actions.closeStop("S1", Outcome.DONE, null, null)
        val photo = android.graphics.Bitmap.createBitmap(64, 48, android.graphics.Bitmap.Config.ARGB_8888)
        val jpeg = java.io.ByteArrayOutputStream().also { photo.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray()
        assertTrue(f.proofs.addJpeg("S1", "PHOTO", jpeg))
        val required = json(403, """{"error":"PASSWORD_CHANGE_REQUIRED"}""")
        f.server.always("POST /sync", required)
        f.server.always("POST /attachments", required)
        f.server.always("GET /trips", required)
        f.server.always("GET /tracking/me", required)

        f.sync.run()
        assertTrue(f.state.mustChangePassword.value)
        assertEquals("the action waits", 1, f.db.outbox().pendingCount())
        assertEquals("the photo waits", 1, f.db.proofs().pendingCount())
    }

    @Test fun `logout forgets the flag and the password`() = runTest {
        f.server.on("POST /login", loginOk(mustChange = true))
        f.device.login("mario@esempio.it", "k7qm-2hxp-9rtw-4fjd", null)
        f.server.on("POST /logout", json(200, """{"ok":true}"""))
        assertTrue(f.device.logout())
        assertFalse(f.state.mustChangePassword.value)
        assertNull(f.device.pendingPassword)
    }
}
