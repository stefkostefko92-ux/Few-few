package eu.carbonstealth.rotta.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/** android/SPEC inv. 25: five languages, the same keys, the same %-arguments, the plural forms each needs. */
class StringsParityTest {
    private val res = File("src/main/res")
    private val locales = mapOf(
        "bg" to setOf("one", "other"),
        "en" to setOf("one", "other"),
        "ro" to setOf("one", "few", "other"),
        "b+es+419" to setOf("one", "many", "other"),
    )

    private data class Entry(val texts: Map<String, String>)

    private fun read(dir: String): Map<String, Entry> {
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(res, "$dir/strings.xml"))
        val out = LinkedHashMap<String, Entry>()
        val root = doc.documentElement
        val nodes = root.childNodes
        for (i in 0 until nodes.length) {
            val n = nodes.item(i) as? Element ?: continue
            if (n.getAttribute("translatable") == "false") continue
            val name = n.getAttribute("name")
            out[name] = when (n.tagName) {
                "plurals" -> {
                    val items = n.getElementsByTagName("item")
                    Entry((0 until items.length).associate { j -> (items.item(j) as Element).let { it.getAttribute("quantity") to it.textContent } })
                }
                else -> Entry(mapOf("" to n.textContent))
            }
        }
        return out
    }

    private fun args(text: String): List<String> = Regex("%(\\d+\\$)?[sd]").findAll(text).map { it.value }.toList().sorted()

    @Test fun `every language has exactly the keys of Italian`() {
        val base = read("values")
        for (locale in locales.keys) {
            val other = read("values-$locale")
            assertEquals("keys in values-$locale", base.keys, other.keys)
        }
    }

    @Test fun `arguments match the Italian text`() {
        val base = read("values")
        for (locale in locales.keys) {
            val other = read("values-$locale")
            for ((key, entry) in base) {
                val expected = args(entry.texts.values.first())
                other.getValue(key).texts.forEach { (q, text) ->
                    assertEquals("$locale/$key[$q]", expected, args(text))
                }
            }
        }
    }

    @Test fun `plurals carry the forms of each language`() {
        for ((locale, forms) in locales) {
            read("values-$locale").filterValues { e -> e.texts.keys != setOf("") }.forEach { (key, e) ->
                assertTrue("$locale/$key has ${e.texts.keys}, needs $forms", e.texts.keys.containsAll(forms))
            }
        }
    }

    @Test fun `no empty translation`() {
        for (dir in listOf("values") + locales.keys.map { "values-$it" }) {
            read(dir).forEach { (key, e) -> e.texts.values.forEach { assertTrue("$dir/$key", it.isNotBlank()) } }
        }
    }
}
