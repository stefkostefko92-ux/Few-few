package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.CompanyBrandDto
import eu.carbonstealth.rotta.net.DriverApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.security.MessageDigest

/** The company's mark as the phone keeps it: `logoSha` names a checked file in the app's own folder. */
@Serializable
data class Brand(val name: String, val color: String? = null, val logoSha: String? = null)

/**
 * The company's mark after sign-in (android/SPEC inv. 42). Name and colour come with every sync; the logo is
 * downloaded only when its SHA-256 changes and kept only when the bytes match it — otherwise the old one stays.
 */
class BrandRepository(private val api: DriverApi, private val dir: File, private val state: AppState) {

    suspend fun apply(company: CompanyBrandDto) {
        val wanted = company.logo?.lowercase()?.takeIf { SHA.matches(it) }
        val kept = state.brand.value?.logoSha?.takeIf { logoFile(it).isFile }
        val logo = when {
            wanted == null -> {
                withContext(Dispatchers.IO) { wipe() }
                null
            }
            wanted == kept -> kept
            else -> fetch(wanted) ?: kept
        }
        val color = company.color?.uppercase()?.takeIf { COLOR.matches(it) }
        state.setBrand(Brand(company.name, color, logo))
    }

    fun logoFile(sha: String): File = File(dir, "logo-${sha.take(16)}.webp")

    /** „Scollega il telefono“, or the company removed its logo. */
    fun wipe() {
        dir.deleteRecursively()
    }

    private suspend fun fetch(sha: String): String? {
        val part = File(dir, "logo.part")
        withContext(Dispatchers.IO) { dir.mkdirs() }
        val got = api.brandLogo(part)
        return withContext(Dispatchers.IO) {
            val ok = got is ApiResult.Ok && part.length() in 1..MAX_BYTES && sha256(part) == sha
            if (!ok) {
                part.delete()
                return@withContext null
            }
            dir.listFiles { f -> f.name.startsWith("logo-") }?.forEach { it.delete() }
            if (part.renameTo(logoFile(sha))) sha else null.also { part.delete() }
        }
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { input ->
            val buf = ByteArray(16 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private companion object {
        const val MAX_BYTES = 2L * 1024 * 1024
        val SHA = Regex("^[0-9a-f]{64}$")
        val COLOR = Regex("^#[0-9A-F]{6}$")
    }
}
