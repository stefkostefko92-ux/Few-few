package eu.carbonstealth.rotta.update

import eu.carbonstealth.rotta.data.Fixtures
import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.AppReleaseDto
import eu.carbonstealth.rotta.net.TestServer.Companion.json
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.security.MessageDigest

/** The app updates itself only from our server, with the same checksum, version and signer (android/SPEC inv. 41). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UpdateManagerTest {
    private val f = Fixtures()
    private val apk = "PK fake apk bytes".toByteArray()
    private val sha = MessageDigest.getInstance("SHA-256").digest(apk).joinToString("") { "%02x".format(it) }
    private val dir = File(f.context.cacheDir, "updates-test").also { it.deleteRecursively() }
    private val installer = FakeInstaller()
    private var sameSigner = true
    private var fileCode: Long? = 12
    private val check = object : ApkCheck {
        override fun sameSigner(apk: File) = sameSigner
        override fun versionCode(apk: File) = fileCode
    }
    private val updates = UpdateManager(f.api, dir, currentCode = 10, check = check, installer = installer)

    @After fun close() {
        dir.deleteRecursively()
        f.close()
    }

    private fun release(code: Int, min: Int, sum: String = sha) =
        """{"latest":{"versionCode":$code,"versionName":"1.$code","minSupported":$min,"sha256":"$sum","sizeBytes":${apk.size}}}"""

    @Test fun `newer is offered, below the minimum is required, the same or none is nothing`() {
        val r = AppReleaseDto(12, "1.12", 9, sha, 1)
        assertEquals(UpdateState.Available(r), UpdatePolicy.decide(10, r))
        assertEquals(UpdateState.Required(r.copy(minSupported = 11)), UpdatePolicy.decide(10, r.copy(minSupported = 11)))
        assertEquals(UpdateState.None, UpdatePolicy.decide(12, r))
        assertEquals(UpdateState.None, UpdatePolicy.decide(10, null))
    }

    @Test fun `the checked file with the same signer goes to the installer`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /app/latest", json(200, release(12, 9)))
        f.server.always("GET /app/apk", MockResponse.Builder().code(200).body(Buffer().write(apk)).build())
        assertTrue(updates.check() is UpdateState.Available)
        assertEquals(InstallOutcome.Started, updates.install())
        assertEquals(apk.toList(), installer.installed.single().readBytes().toList())
    }

    @Test fun `a wrong checksum or another signer is never installed, and the file is gone`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /app/apk", MockResponse.Builder().code(200).body(Buffer().write(apk)).build())
        f.server.on("GET /app/latest", json(200, release(12, 9, sum = "0".repeat(64))), json(200, release(12, 9)))
        updates.check()
        assertEquals(InstallOutcome.BadChecksum, updates.install())
        updates.check()
        sameSigner = false
        assertEquals(InstallOutcome.BadSigner, updates.install())
        assertTrue(installer.installed.isEmpty())
        assertFalse(dir.listFiles().orEmpty().any { it.extension == "apk" })
    }

    @Test fun `a file that is not the announced version is never installed, so the app cannot loop on its own update`() = runTest {
        // 03.12.2026: the release said 123, the file was versionCode 1 (the installed one).
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /app/latest", json(200, release(12, 11)))
        f.server.always("GET /app/apk", MockResponse.Builder().code(200).body(Buffer().write(apk)).build())
        assertTrue(updates.check() is UpdateState.Required)
        fileCode = 10
        assertEquals(InstallOutcome.WrongVersion, updates.install())
        fileCode = null
        assertEquals(InstallOutcome.WrongVersion, updates.install())
        assertTrue(installer.installed.isEmpty())
        assertFalse(dir.listFiles().orEmpty().any { it.extension == "apk" })
        fileCode = 12
        assertEquals(InstallOutcome.Started, updates.install())
    }

    @Test fun `a check without an answer says so and keeps what was known`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.on("GET /app/latest", json(200, release(12, 9)), json(503, """{"error":"DOWN"}"""))
        assertTrue(updates.check() is UpdateState.Available)
        // No answer is not "up to date": the screen must not say "this is the latest version".
        assertNull(updates.check())
        assertTrue(updates.state.value is UpdateState.Available)
    }

    @Test fun `without the permission to install, the phone is asked first`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /app/latest", json(200, release(12, 9)))
        installer.allowed = false
        updates.check()
        assertEquals(InstallOutcome.NeedsPermission, updates.install())
        assertEquals(0, f.server.sent("GET /app/apk").size)
    }

    @Test fun `the Google Play build never asks our server, never downloads, never installs`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        f.server.always("GET /app/latest", json(200, release(12, 11)))
        f.server.always("GET /app/apk", MockResponse.Builder().code(200).body(Buffer().write(apk)).build())
        val play = UpdateManager(f.api, dir, currentCode = 10, check = check, installer = installer, enabled = false)
        assertEquals(UpdateState.None, play.check())
        play.checkIfDue(now = Long.MAX_VALUE)
        assertEquals(InstallOutcome.Nothing, play.install())
        assertEquals(UpdateState.None, play.state.value)
        assertEquals(0, f.server.sent("GET /app/latest").size)
        assertEquals(0, f.server.sent("GET /app/apk").size)
        assertTrue(installer.installed.isEmpty())
    }

    private class FakeInstaller : ApkInstaller {
        var allowed = true
        val installed = mutableListOf<File>()
        override fun canInstall() = allowed
        override fun install(apk: File) {
            installed += apk
        }
    }
}
