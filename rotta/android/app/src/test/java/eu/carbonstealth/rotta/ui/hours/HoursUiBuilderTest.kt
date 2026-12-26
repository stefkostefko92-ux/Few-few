package eu.carbonstealth.rotta.ui.hours

import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.data.HoursRejection
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.PunchDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.YearMonth

/** What „Ore“ draws (android/SPEC inv. 48): the buttons follow what the server will accept, „today“ is Rome's. */
class HoursUiBuilderTest {
    private val december = YearMonth.of(2026, 12)

    /** 08:00 in Rome on 5 December. */
    private val now = Instant.parse("2026-12-05T07:00:00Z").toEpochMilli()

    private fun snapshot(info: HoursInfoDto?, today: List<PunchDto> = emptyList()) = HoursResponse(
        enabled = true, punches = true, info = info, month = "2026-12", status = "OPEN", version = 1,
        today = today, lastPunch = today.lastOrNull(),
    )

    private fun read() = HoursInfoDto(version = "2026-12:ab12cd34", acknowledged = true, controller = "Trasporti Esempio Srl")

    @Test fun `without the information nothing can be punched, like on the server`() {
        val ui = HoursUiBuilder.build(december, december, snapshot(info = null), emptyList(), null, false, now)
        assertFalse(ui.infoRead)
        assertTrue(ui.shiftButtons.isEmpty())
    }

    @Test fun `with the information read the shift can start`() {
        val ui = HoursUiBuilder.build(december, december, snapshot(read()), emptyList(), null, false, now)
        assertEquals(listOf(ShiftKind.START), ui.shiftButtons)
    }

    @Test fun `after midnight in Rome yesterday's punches are not today's, even before the next sync`() {
        val lateYesterday = PunchDto("END", "2026-12-04T22:30:00.000Z", "APP") // 23:30 on the 4th in Rome
        val afterMidnight = PunchDto("START", "2026-12-04T23:30:00.000Z", "APP") // 00:30 on the 5th in Rome
        val ui = HoursUiBuilder.build(december, december, snapshot(read(), listOf(lateYesterday, afterMidnight)), emptyList(), null, false, now)
        assertEquals(listOf("START"), ui.today.map { it.kind })
    }

    @Test fun `a refused month answer is told apart from a refused punch`() {
        val ui = HoursUiBuilder.build(december, december, snapshot(read()), emptyList(), HoursRejection.MONTH, false, now)
        assertEquals(HoursRejection.MONTH, ui.rejected)
    }
}
