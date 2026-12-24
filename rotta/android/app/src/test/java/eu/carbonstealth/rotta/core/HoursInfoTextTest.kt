package eu.carbonstealth.rotta.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import java.security.MessageDigest
import javax.xml.parsers.DocumentBuilderFactory

/**
 * The text of the information is versioned (android/SPEC inv. 50, server inv. 93): the driver confirms what this app
 * shows, so a change of any `hi_*` or `hours_info_*` string in any of the five languages must raise
 * [HoursInfoText.REV] (and `HOURS_INFO_TEXT_REV` on the server). The update notice itself is not the information.
 */
class HoursInfoTextTest {
    private val res = File("src/main/res")
    private val dirs = listOf("values", "values-bg", "values-en", "values-ro", "values-b+es+419")
    private val excluded = setOf("hours_info_update")

    /** The fingerprint of the text for each revision; a new revision adds a line, the old ones stay. */
    private val expected = mapOf(
        1 to "0356f9debfed28f47cb53dd5384cb1ad3d29209ea2008dc84352a2e3779a565d",
    )

    private fun lines(dir: String): List<String> {
        val root = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(res, "$dir/strings.xml")).documentElement
        val out = mutableListOf<String>()
        val nodes = root.childNodes
        for (i in 0 until nodes.length) {
            val n = nodes.item(i) as? Element ?: continue
            val name = n.getAttribute("name")
            if (!(name.startsWith("hi_") || name.startsWith("hours_info_")) || name in excluded) continue
            if (n.tagName == "plurals") {
                val items = n.getElementsByTagName("item")
                for (j in 0 until items.length) {
                    val item = items.item(j) as Element
                    out += "$dir\t$name\t${item.getAttribute("quantity")}\t${item.textContent}"
                }
            } else {
                out += "$dir\t$name\t\t${n.textContent}"
            }
        }
        return out
    }

    private fun fingerprint(): String {
        val text = dirs.flatMap(::lines).sorted().joinToString("\n")
        return MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    }

    @Test fun `the text of the information matches its revision`() {
        assertTrue("every language has the information", dirs.all { lines(it).isNotEmpty() })
        assertEquals(
            "The text of the information changed: raise HoursInfoText.REV and HOURS_INFO_TEXT_REV (src/payroll/info.ts) together " +
                "and add the new fingerprint here",
            expected[HoursInfoText.REV],
            fingerprint(),
        )
    }

    @Test fun `a newer server text is outdated here, an older or equal one is not`() {
        assertTrue(HoursInfoText.outdated(HoursInfoText.REV + 1))
        assertFalse(HoursInfoText.outdated(HoursInfoText.REV))
        assertFalse("an older server sends 0", HoursInfoText.outdated(0))
    }
}
