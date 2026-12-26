package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.net.AbsenceDto
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.RottaJson
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.YearMonth

/** Data minimisation: the sheets, the absences, and what a revocation wipes (android/SPEC inv. 4, 48, 49). */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class PrivacyHardeningTest {
    private val f = Fixtures()
    private val dir = File(f.context.cacheDir, "hours-privacy")
    private val hours = HoursRepository(f.db, f.api, f.state, f.clock, dir)

    @After fun close() {
        hours.wipeFiles()
        f.close()
    }

    private fun sheet(name: String, modifiedAt: Long) = File(dir, name).also {
        dir.mkdirs()
        it.writeText("%PDF")
        it.setLastModified(modifiedAt)
    }

    // 1. The sheets

    @Test fun `a sheet older than an hour is expired, a fresh one and a kept one are not`() {
        val now = 10_000_000L
        val list = listOf(
            PdfCache.Entry("old.pdf", now - PdfCache.TTL_MS),
            PdfCache.Entry("fresh.pdf", now - PdfCache.TTL_MS + 1),
            PdfCache.Entry("kept.pdf", now - 5 * PdfCache.TTL_MS),
            PdfCache.Entry("future.pdf", now + 1),
        )
        assertEquals(listOf("old.pdf", "future.pdf"), PdfCache.expired(list, now, keep = setOf("kept.pdf")))
        assertEquals(listOf("old.pdf", "fresh.pdf", "future.pdf"), PdfCache.expired(list, now, ttlMs = 0, keep = setOf("kept.pdf")))
    }

    @Test fun `the sweep deletes the expired files from the folder`() {
        val now = System.currentTimeMillis()
        sheet("ore-2026-10.pdf", now - 2 * PdfCache.TTL_MS)
        sheet("ore-2026-11.pdf", now - 1_000)
        PdfCache.sweep(dir, now)
        assertFalse(File(dir, "ore-2026-10.pdf").exists())
        assertTrue(File(dir, "ore-2026-11.pdf").exists())
    }

    @Test fun `at app start no sheet survives`() {
        val now = System.currentTimeMillis()
        sheet("ore-2026-11.pdf", now)
        hours.sweepFiles()
        assertEquals(0, dir.listFiles()?.size ?: 0)
    }

    // 6. Absences older than the previous month

    @Test fun `only the current and the previous month keep absences`() {
        val now = YearMonth.of(2026, 12)
        assertTrue(HoursPrivacy.keepsAbsences(YearMonth.of(2026, 12), now))
        assertTrue(HoursPrivacy.keepsAbsences(YearMonth.of(2026, 11), now))
        assertTrue(HoursPrivacy.keepsAbsences(YearMonth.of(2027, 1), now))
        assertFalse(HoursPrivacy.keepsAbsences(YearMonth.of(2026, 10), now))
    }

    private suspend fun put(month: YearMonth) {
        val r = HoursResponse(
            enabled = true, month = month.toString(),
            absences = listOf(AbsenceDto(id = "a", kind = "MALATTIA", fromDate = "$month-02", toDate = "$month-03", status = "APPROVED", protocol = true)),
        )
        f.db.hours().put(HoursCacheEntity(month.toString(), RottaJson.encodeToString(HoursResponse.serializer(), r), 1L))
    }

    @Test fun `old months lose their absences, recent ones keep them`() = runTest {
        val now = hours.currentMonth()
        put(now); put(now.minusMonths(1)); put(now.minusMonths(2)); put(now.minusMonths(7))
        hours.dropOldAbsences()
        assertNotNull(hours.cached(now)?.absences)
        assertNotNull(hours.cached(now.minusMonths(1))?.absences)
        assertNull(hours.cached(now.minusMonths(2))?.absences)
        assertNull(hours.cached(now.minusMonths(7))?.absences)
    }

    // 3. Revocation

    @Test fun `revocation wipes chat, hours with absences and sheets but keeps the outbox`() = runTest {
        var forgotten = 0
        val device = DeviceSession(f.db, f.api, f.api.auth, f.state, f.proofs, f.tracking, stopTracking = {}, forgetHours = { forgotten++; hours.wipeFiles() })
        f.identify("drv-1")
        put(hours.currentMonth())
        sheet("ore-2026-11.pdf", System.currentTimeMillis())
        f.db.chat().insert(MessageEntity(0, null, "m1", true, "ciao", 1L, "PENDING", null, false))
        f.state.setChatCursor("c1")
        f.state.setHoursEnabled(true)
        f.db.outbox().insert(hours.op(HOURS_INFO_ACK, payload = "v1"))

        device.onRevoked(now = 1_000L)

        assertEquals(1, forgotten)
        assertTrue(f.db.hours().all().isEmpty())
        assertFalse(File(dir, "ore-2026-11.pdf").exists())
        assertTrue(f.db.chat().pending().isEmpty())
        assertNull(f.state.chatCursor)
        assertFalse(f.state.hoursEnabled.value)
        assertEquals(1, device.unsentCount())
    }
}
