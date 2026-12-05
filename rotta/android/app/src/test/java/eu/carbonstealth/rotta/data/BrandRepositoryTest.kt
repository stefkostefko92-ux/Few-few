package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.data.Fixtures.Companion.PAIR
import eu.carbonstealth.rotta.net.CompanyBrandDto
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

/** The company's mark after sign-in (android/SPEC inv. 42). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class BrandRepositoryTest {
    private val f = Fixtures()
    private val dir = File(f.context.filesDir, "brand-test").also { it.deleteRecursively() }
    private val brand = BrandRepository(f.api, dir, f.state)
    private val logo = "RIFF logo bytes WEBP".toByteArray()
    private val sha = MessageDigest.getInstance("SHA-256").digest(logo).joinToString("") { "%02x".format(it) }

    @After fun close() {
        dir.deleteRecursively()
        f.close()
    }

    private fun serveLogo(bytes: ByteArray = logo) =
        f.server.always("GET /brand/logo", MockResponse.Builder().code(200).body(Buffer().write(bytes)).build())

    @Test fun `a new logo is fetched once, checked and kept, and the same one is not fetched again`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        serveLogo()
        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", "#0b6e4f", sha))
        assertEquals(Brand("Trasporti Esempio Srl", "#0B6E4F", sha), f.state.brand.value)
        assertEquals(logo.toList(), brand.logoFile(sha).readBytes().toList())

        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", "#0B6E4F", sha))
        assertEquals(1, f.server.sent("GET /brand/logo").size)
    }

    @Test fun `bytes that do not match the checksum are dropped and the old logo stays`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        serveLogo()
        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", null, sha))
        val other = "f".repeat(64)
        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", null, other))
        assertEquals(sha, f.state.brand.value?.logoSha)
        assertTrue(brand.logoFile(sha).isFile)
        assertFalse(brand.logoFile(other).exists())
        assertEquals(listOf("logo-${sha.take(16)}.webp"), dir.list()!!.toList())
    }

    @Test fun `no logo on the server deletes the file, a bad colour is ignored, sign-out wipes`() = runTest {
        f.identify()
        f.server.always("POST /token/refresh", json(200, PAIR))
        serveLogo()
        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", "#0B6E4F", sha))
        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", "blue", null))
        assertEquals(Brand("Trasporti Esempio Srl", null, null), f.state.brand.value)
        assertFalse(brand.logoFile(sha).exists())

        brand.apply(CompanyBrandDto("Trasporti Esempio Srl", "#0B6E4F", sha))
        brand.wipe()
        f.state.clear()
        assertFalse(dir.exists())
        assertNull(f.state.brand.value)
    }
}
