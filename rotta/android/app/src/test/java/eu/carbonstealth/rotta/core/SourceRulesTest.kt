package eu.carbonstealth.rotta.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Static rules over the sources: logs (inv. 28), manifest (inv. 5, 6a, 13, 21, 21a), network (inv. 6), no SVG. */
class SourceRulesTest {
    private val main = File("src/main")
    private val manifest = File(main, "AndroidManifest.xml").readText()

    @Test fun `no logging that could carry personal data`() {
        val dirs = listOf(File(main, "java"))
        val offenders = dirs.flatMap { it.walkTopDown().toList() }.filter { it.extension == "kt" }.flatMap { f ->
            f.readLines().mapIndexedNotNull { i, line ->
                val code = line.substringBefore("//")
                if (Regex("""\bLog\.[vdiwe]\(|android\.util\.Log\b|\bprintln\(|printStackTrace\(""").containsMatchIn(code)) "${f.name}:${i + 1}" else null
            }
        }
        assertEquals(emptyList<String>(), offenders)
    }

    @Test fun `Firebase lives only in the push package`() {
        val outside = File(main, "java").walkTopDown().filter { it.extension == "kt" }
            .filter { f -> f.readText().contains("com.google.firebase") && f.parentFile?.name != "push" }
            .map { it.name }.toList()
        assertEquals(emptyList<String>(), outside)
    }

    @Test fun `Firebase never starts by itself and the messaging service stays private`() {
        val provider = Regex(
            """<provider\s+android:name="com\.google\.firebase\.provider\.FirebaseInitProvider"[^>]*/>""",
        ).find(manifest)?.value.orEmpty()
        assertTrue("FirebaseInitProvider is removed", provider.contains("""tools:node="remove""""))
        assertTrue(Regex("""android:name="firebase_messaging_auto_init_enabled"\s+android:value="false"""").containsMatchIn(manifest))
        assertTrue(Regex("""android:name="firebase_messaging_installation_id_enabled"\s+android:value="true"""").containsMatchIn(manifest))
        assertTrue(Regex("""android:name="delivery_metrics_exported_to_big_query_enabled"\s+android:value="false"""").containsMatchIn(manifest))
        val service = Regex("""<service\s+android:name="\.push\.RottaMessagingService"[^>]*>""").find(manifest)?.value.orEmpty()
        assertTrue(service.contains("""android:exported="false""""))
    }

    @Test fun `the live stream is opened and read only by the sync package (inv 44)`() {
        val files = File(main, "java").walkTopDown().filter { it.extension == "kt" }.toList()
        val readers = files.filter { it.readText().contains("LiveChannel(") }.map { it.name }.sorted()
        // Built once in the graph, defined in sync/ — no screen parses the stream itself.
        assertEquals(listOf("AppGraph.kt", "LiveChannel.kt"), readers)
        val parsers = files.filter { it.readText().contains("event:") }.map { "${it.parentFile?.name}/${it.name}" }
        assertEquals(listOf("sync/LiveChannel.kt"), parsers)
    }

    @Test fun `no SVG or vector drawables anywhere (repo rule)`() {
        val res = File(main, "res").walkTopDown().filter { it.isFile }.toList()
        assertTrue(res.none { it.extension.equals("svg", true) })
        assertTrue(res.filter { it.extension == "xml" }.none { it.readText().contains("<vector") })
    }

    @Test fun `background location is never requested`() {
        assertFalse(manifest.contains("ACCESS_BACKGROUND_LOCATION"))
        assertTrue(manifest.contains("android.permission.ACCESS_FINE_LOCATION"))
        assertTrue(manifest.contains("android.permission.ACCESS_COARSE_LOCATION"))
        assertTrue(manifest.contains("android.permission.FOREGROUND_SERVICE_LOCATION"))
    }

    @Test fun `the trip service is location-typed and not exported`() {
        val service = Regex("""<service\s+android:name="\.tracking\.TrackingService"[^>]*/>""").find(manifest)?.value.orEmpty()
        assertTrue(service.contains("""android:foregroundServiceType="location""""))
        assertTrue(service.contains("""android:exported="false""""))
    }

    @Test fun `only the launcher activity is exported`() {
        val exported = Regex("""android:exported="true"""").findAll(manifest).count()
        assertEquals(1, exported)
    }

    @Test fun `monitoring flag, no backup, network config`() {
        assertTrue(manifest.contains("""android:name="isMonitoringTool""""))
        assertTrue(manifest.contains("""android:value="enterprise_management""""))
        assertTrue(manifest.contains("""android:allowBackup="false""""))
        assertTrue(manifest.contains("@xml/data_extraction_rules"))
        val net = File(main, "res/xml/network_security_config.xml").readText()
        assertTrue(net.contains("""<base-config cleartextTrafficPermitted="false">"""))
        assertTrue(net.contains("""<certificates src="system" />"""))
        assertFalse(net.contains("""src="user""""))
        assertFalse(net.contains("domain-config"))
    }
}
