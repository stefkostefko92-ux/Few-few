package eu.carbonstealth.rotta.data

import eu.carbonstealth.rotta.core.HoursInfoText
import androidx.room.withTransaction
import eu.carbonstealth.rotta.core.HoursMonths
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.core.ShiftKind
import eu.carbonstealth.rotta.core.ShiftRules
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.net.HoursResponse
import eu.carbonstealth.rotta.net.OtherWeekDto
import eu.carbonstealth.rotta.net.RottaJson
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.SerializationException
import kotlinx.serialization.Serializable
import java.io.File
import java.time.YearMonth
import java.util.UUID

const val SHIFT_PUNCH = "SHIFT_PUNCH"
const val HOURS_INFO_ACK = "HOURS_INFO_ACK"
const val MONTH_CONFIRM = "MONTH_CONFIRM"
const val MONTH_DISPUTE = "MONTH_DISPUTE"

/** What the server refused: a punch, the answer about a month the office changed meanwhile, or an absence. */
enum class HoursRejection { PUNCH, MONTH, ABSENCE }

/** What MONTH_CONFIRM and MONTH_DISPUTE keep in the queue until they are sent. */
@Serializable
data class MonthPayload(
    val month: String,
    val version: Int,
    val otherEmployer: Boolean? = null,
    val otherWeeks: List<OtherWeekDto>? = null,
    val note: String? = null,
)

/**
 * The hours for the payroll (android/SPEC inv. 48): the server's last answer per month in Room, and the driver's
 * punches, the „Ho letto“ and the month's answer as queued operations — idempotent by opId like every other action.
 * A punch carries a kind and a time and nothing else: no position, no session.
 */
class HoursRepository(
    private val db: RottaDatabase,
    private val api: DriverApi,
    private val state: AppState,
    private val clock: ServerClock,
    private val dir: File,
) {
    sealed interface Result {
        data object Queued : Result

        /** Wrong order, information not read, or the month is not waiting for the driver. */
        data object NotAllowed : Result
        data object Invalid : Result
    }

    sealed interface Pdf {
        data class Ready(val file: File) : Pdf
        data object NotClosed : Pdf
        data object Failed : Pdf
    }

    /** The month the company counts now. */
    fun currentMonth(): YearMonth = HoursMonths.at(clock.now())

    /** The server's time now, for „today“ in Rome. */
    fun now(): Long = clock.now()

    /**
     * Reads [month] and keeps it. `enabled: false`, or our own 404 (`NOT_FOUND`: an older server without the route),
     * closes the section and drops the copies; any other failure — a proxy's 404 too — or no network keeps the last
     * copy. True when the server answered.
     */
    suspend fun refresh(month: YearMonth = currentMonth()): Boolean = when (val r = api.hours(month.toString())) {
        is ApiResult.Ok -> {
            if (r.value.enabled) {
                state.setHoursEnabled(true)
                val keep = HoursPrivacy.keepsAbsences(month, currentMonth())
                val value = if (keep) r.value else r.value.copy(absences = null)
                db.hours().put(HoursCacheEntity(month.toString(), RottaJson.encodeToString(HoursResponse.serializer(), value), clock.now()))
                dropOldAbsences()
            } else {
                close()
            }
            true
        }
        is ApiResult.Failure -> {
            if (r.status == 404 && r.code == "NOT_FOUND") close()
            false
        }
        ApiResult.Offline, ApiResult.Unauthorized -> false
    }

    /** Absence kind and certificate flag are art. 9 data: only the current and the previous month keep them. */
    internal suspend fun dropOldAbsences() {
        val now = currentMonth()
        for (row in db.hours().all()) {
            val m = HoursMonths.parse(row.month) ?: continue
            if (HoursPrivacy.keepsAbsences(m, now)) continue
            val r = decode(row) ?: continue
            if (r.absences == null) continue
            db.hours().put(row.copy(json = RottaJson.encodeToString(HoursResponse.serializer(), r.copy(absences = null))))
        }
    }

    private suspend fun close() {
        state.setHoursEnabled(false)
        db.hours().clear()
    }

    fun observe(month: YearMonth): Flow<HoursResponse?> = db.hours().observe(month.toString()).map { it?.let(::decode) }

    fun observePending(): Flow<List<OutboxOp>> = db.outbox().observeHours()

    private fun decode(row: HoursCacheEntity): HoursResponse? = try {
        RottaJson.decodeFromString(HoursResponse.serializer(), row.json)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    /** The newest answer of any month: its last punch and its information are what the server knows now. */
    internal suspend fun latest(): HoursResponse? = db.hours().latest()?.let(::decode)

    /** The kept answer of [month]. */
    internal suspend fun cached(month: YearMonth): HoursResponse? = db.hours().get(month.toString())?.let(::decode)

    /**
     * The server took the withdrawal of [absenceId]: every kept month shows it withdrawn at once, so „Annulla
     * richiesta“ does not come back while the month cannot be read again.
     */
    internal suspend fun markCancelled(absenceId: String) {
        for (row in db.hours().all()) {
            val r = decode(row) ?: continue
            val list = r.absences ?: continue
            if (list.none { it.id == absenceId && it.status == "REQUESTED" }) continue
            val next = r.copy(absences = list.map { if (it.id == absenceId) it.copy(status = "CANCELLED") else it })
            db.hours().put(row.copy(json = RottaJson.encodeToString(HoursResponse.serializer(), next)))
        }
    }

    /** „Ho letto“: the punches unlock at once, before the server has the answer. Not for a text this app lacks. */
    suspend fun acknowledge(): Result {
        val dto = latest()?.info ?: return Result.Invalid
        if (HoursInfoText.outdated(dto.textRev)) return Result.Invalid
        val info = dto.version.takeIf { it.isNotEmpty() } ?: return Result.Invalid
        return db.withTransaction {
            if (db.outbox().pendingHours().none { it.type == HOURS_INFO_ACK && it.payload == info }) {
                db.outbox().insert(op(HOURS_INFO_ACK, payload = info))
            }
            Result.Queued
        }
    }

    /** A punch: only one the order allows now, with the queued ones counted (`ShiftRules.next`). */
    suspend fun punch(kind: ShiftKind): Result = db.withTransaction {
        val snapshot = latest() ?: return@withTransaction Result.NotAllowed
        val info = snapshot.info ?: return@withTransaction Result.NotAllowed
        if (!snapshot.punches) return@withTransaction Result.NotAllowed
        val pending = db.outbox().pendingHours()
        if (!infoRead(info, pending)) return@withTransaction Result.NotAllowed
        val queued = pending.filter { it.type == SHIFT_PUNCH }.mapNotNull { it.outcomeCode }
        if (kind !in ShiftRules.next(snapshot.lastPunch?.kind, queued)) return@withTransaction Result.NotAllowed
        db.outbox().insert(op(SHIFT_PUNCH, outcomeCode = kind.code))
        Result.Queued
    }

    /**
     * „Confermo“ on a closed month, with the answer about other employers (art. 4 c. 4 D.Lgs. 234/2007): „No“, or
     * „Sì“ with the minutes per week — at least one week, each 0..[WEEK_MAX_MIN], Mondays from the month's own weeks.
     */
    suspend fun confirm(month: YearMonth, otherEmployer: Boolean, otherWeeks: List<OtherWeekDto> = emptyList()): Result {
        if (otherEmployer && (otherWeeks.isEmpty() || otherWeeks.any { it.minutes !in 0..WEEK_MAX_MIN })) return Result.Invalid
        return answerMonth(month, MONTH_CONFIRM) { version ->
            MonthPayload(month.toString(), version, otherEmployer = otherEmployer, otherWeeks = otherWeeks.takeIf { otherEmployer })
        }
    }

    /** „Segnalo un errore“: a note of 1–1000 characters for the office. */
    suspend fun dispute(month: YearMonth, note: String): Result {
        val clean = note.trim()
        if (clean.isEmpty() || clean.length > NOTE_MAX) return Result.Invalid
        return answerMonth(month, MONTH_DISPUTE) { version -> MonthPayload(month.toString(), version, note = clean) }
    }

    private suspend fun answerMonth(month: YearMonth, type: String, payload: (Int) -> MonthPayload): Result = db.withTransaction {
        val snapshot = cached(month) ?: return@withTransaction Result.NotAllowed
        if (snapshot.status != "CLOSED" || snapshot.version < 1) return@withTransaction Result.NotAllowed
        val queued = db.outbox().pendingHours().any { (it.type == MONTH_CONFIRM || it.type == MONTH_DISPUTE) && monthOf(it) == month.toString() }
        if (queued) return@withTransaction Result.NotAllowed
        db.outbox().insert(op(type, payload = RottaJson.encodeToString(MonthPayload.serializer(), payload(snapshot.version))))
        Result.Queued
    }

    /** The sheet of a closed month into the cache folder, for the FileProvider to hand to a PDF viewer. */
    suspend fun downloadPdf(month: YearMonth): Pdf {
        dir.mkdirs()
        PdfCache.sweep(dir, System.currentTimeMillis())
        val file = File(dir, "ore-$month.pdf")
        return when (val r = api.hoursPdf(month.toString(), file)) {
            is ApiResult.Ok -> Pdf.Ready(file)
            is ApiResult.Failure -> if (r.status == 409) Pdf.NotClosed else Pdf.Failed
            ApiResult.Offline, ApiResult.Unauthorized -> Pdf.Failed
        }
    }

    /** App start: no sheet survives a process; the next one is downloaded again. */
    fun sweepFiles() {
        PdfCache.sweep(dir, System.currentTimeMillis(), ttlMs = 0)
    }

    /** Sign-out: the sheets hold personal data and go with the account. */
    fun wipeFiles() {
        dir.deleteRecursively()
    }

    private fun monthOf(op: OutboxOp): String? = op.payload?.let {
        try {
            RottaJson.decodeFromString(MonthPayload.serializer(), it).month
        } catch (_: SerializationException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    internal fun op(type: String, outcomeCode: String? = null, payload: String? = null) = OutboxOp(
        opId = UUID.randomUUID().toString(),
        type = type,
        stopId = "",
        outcomeCode = outcomeCode,
        note = null,
        collectedCents = null,
        barcode = null,
        at = clock.now(),
        payload = payload,
    )

    companion object {
        const val NOTE_MAX = 1000
        const val WEEK_MAX_MIN = 4200

        /** „Ho letto“ is said for this version of the information: by the server, or queued here. */
        fun infoRead(info: HoursInfoDto?, pending: List<OutboxOp>): Boolean =
            info != null && (info.acknowledged || pending.any { it.type == HOURS_INFO_ACK && it.payload == info.version })
    }
}

/** Which months keep the driver's absences in the cache (art. 9 data minimisation). */
object HoursPrivacy {
    /** The current and the previous month; anything older, or an unreadable month, does not. */
    fun keepsAbsences(month: YearMonth, current: YearMonth): Boolean = !month.isBefore(current.minusMonths(1))
}

/** The monthly sheets in the cache folder hold personal data: they live one hour at most. */
object PdfCache {
    const val TTL_MS = 3_600_000L

    data class Entry(val name: String, val modifiedAt: Long)

    /** Names to delete: older than [ttlMs] at [now] (a time in the future counts as old), except those in [keep]. */
    fun expired(entries: List<Entry>, now: Long, ttlMs: Long = TTL_MS, keep: Set<String> = emptySet()): List<String> =
        entries.filter { it.name !in keep && (it.modifiedAt > now || now - it.modifiedAt >= ttlMs) }.map { it.name }

    fun sweep(dir: File, now: Long, ttlMs: Long = TTL_MS, keep: Set<String> = emptySet()) {
        val files = dir.listFiles() ?: return
        val gone = expired(files.map { Entry(it.name, it.lastModified()) }, now, ttlMs, keep).toSet()
        for (f in files) if (f.name in gone) f.deleteRecursively()
    }
}
