package eu.carbonstealth.rotta.net

import kotlinx.serialization.Serializable

/**
 * `GET /hours/{YYYY-MM}` (server inv. 91, android/SPEC inv. 48). Every text that a newer server may extend — the
 * source, the state, a warning, a punch kind — is a plain string, and every field has a default: a value this
 * version does not know never breaks the parse (the screen shows it neutrally, see `HoursKinds`).
 */
@Serializable
data class HoursResponse(
    val enabled: Boolean = false,
    /** False: no shift card and no reminder (the company or the driver does not punch here); the rest stays. */
    val punches: Boolean = false,
    val info: HoursInfoDto? = null,
    val month: String = "",
    val status: String = "",
    val version: Int = 1,
    val confirmedAt: String? = null,
    val otherEmployer: Boolean? = null,
    val disputedAt: String? = null,
    /** The weeks (Mondays) that end in the month: the hours for other employers are asked per week, once each. */
    val weeks: List<HoursWeekDto> = emptyList(),
    val days: List<HoursDayDto> = emptyList(),
    val totals: HoursTotalsDto? = null,
    val today: List<PunchDto> = emptyList(),
    val lastPunch: PunchDto? = null,
    val nextAllowed: List<String> = emptyList(),
    val corrections: List<CorrectionDto> = emptyList(),
)

/** The information before the punches (art. 13 GDPR …): who, how long, and whether this version is read. */
@Serializable
data class HoursInfoDto(
    val version: String = "",
    val acknowledged: Boolean = false,
    val controller: String = "",
    val address: String? = null,
    val contact: String? = null,
    val dpo: String? = null,
    val consultant: String? = null,
    /** Where the hours come from; the text of „Cosa registriamo“ follows it (a change asks a new „Ho letto“). */
    val sources: HoursSourcesDto = HoursSourcesDto(),
    val disciplinary: Boolean = false,
    /** The day (Europe/Rome, `YYYY-MM-DD`) from which the data may serve disciplinary ends; only after it. */
    val disciplinarySince: String? = null,
    val retentionYears: Int = 5,
    val noticeUrl: String? = null,
)

/** An older server without `sources` described both: the default keeps that text. */
@Serializable
data class HoursSourcesDto(val app: Boolean = true, val tacho: Boolean = true)

@Serializable
data class HoursWeekDto(val monday: String = "", val otherMinutes: Int? = null)

/** A change by the office, always a new record with its reason; [type] may be one a newer server adds. */
@Serializable
data class CorrectionDto(
    val type: String = "",
    val date: String = "",
    val at: String? = null,
    val punchKind: String? = null,
    val category: String? = null,
    val minutes: Int? = null,
    val reason: String = "",
)

@Serializable
data class HoursDayDto(
    val date: String = "",
    val source: String? = null,
    val drivingMin: Int = 0,
    val otherWorkMin: Int = 0,
    val availableMin: Int = 0,
    val breakMin: Int = 0,
    val adjustWorkMin: Int = 0,
    val adjustAvailableMin: Int = 0,
    val workMin: Int = 0,
    val ordinaryMin: Int = 0,
    val overtimeMin: Int = 0,
    val nightMin: Int = 0,
    val holidayMin: Int = 0,
    val sundayMin: Int = 0,
    val holiday: Boolean = false,
    val warnings: List<String> = emptyList(),
)

@Serializable
data class HoursTotalsDto(
    val drivingMin: Int = 0,
    val otherWorkMin: Int = 0,
    val availableMin: Int = 0,
    val breakMin: Int = 0,
    val workMin: Int = 0,
    val ordinaryMin: Int = 0,
    val overtimeMin: Int = 0,
    val nightMin: Int = 0,
    val holidayMin: Int = 0,
    val sundayMin: Int = 0,
)

/** One punch: `kind` is START, BREAK_START, BREAK_END or END; `source` (APP or OFFICE) only in the day's list. */
@Serializable
data class PunchDto(
    val kind: String = "",
    val at: String = "",
    val source: String? = null,
)
