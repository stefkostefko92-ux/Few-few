package eu.carbonstealth.rotta.data

import android.content.Context
import androidx.core.content.edit
import eu.carbonstealth.rotta.net.ChecklistTemplateDto
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.net.PushConfigDto
import eu.carbonstealth.rotta.net.RottaJson
import eu.carbonstealth.rotta.ui.theme.ThemeMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerializationException

/** Who this phone belongs to and what the company allows; nothing secret (the token is in the vault). */
data class Identity(
    val driverId: String,
    val driverName: String,
    val companyName: String,
    val deviceId: String,
)

/** Unsent work kept after the device was revoked (android/SPEC inv. 4). */
data class Revocation(val driverId: String, val at: Long)

class AppState(context: Context) {
    private val prefs = context.getSharedPreferences("rotta_state", Context.MODE_PRIVATE)

    private val _identity = MutableStateFlow(readIdentity())
    val identity: StateFlow<Identity?> = _identity.asStateFlow()

    private val _profile = MutableStateFlow(readJson(K_PROFILE, ProfileDto.serializer()))
    val profile: StateFlow<ProfileDto?> = _profile.asStateFlow()

    private val _revocation = MutableStateFlow(readRevocation())
    val revocation: StateFlow<Revocation?> = _revocation.asStateFlow()

    private val _demo = MutableStateFlow(prefs.getBoolean(K_DEMO, false))

    /** The phone runs the built-in demo: no server, no data leaves the phone (demo/DemoBackend.kt). */
    val demo: StateFlow<Boolean> = _demo.asStateFlow()

    private val _mustChangePassword = MutableStateFlow(prefs.getBoolean(K_MUST_CHANGE, false))

    /** The temporary password from the office is still in use: only the change screen shows (inv. 30). */
    val mustChangePassword: StateFlow<Boolean> = _mustChangePassword.asStateFlow()

    private val _theme = MutableStateFlow(ThemeMode.of(prefs.getString(K_THEME, null)))

    /** „Aspetto“: light unless the driver chose otherwise; a phone setting, kept across sign-out (inv. 32). */
    val theme: StateFlow<ThemeMode> = _theme.asStateFlow()

    private val _notificationsAsked = MutableStateFlow(prefs.getBoolean(K_NOTIF_ASKED, false))

    /** The driver answered the offer on "Oggi" (yes or "not now"): it is not shown again (inv. 34). */
    val notificationsAsked: StateFlow<Boolean> = _notificationsAsked.asStateFlow()

    fun markNotificationsAsked() {
        prefs.edit { putBoolean(K_NOTIF_ASKED, true) }
        _notificationsAsked.value = true
    }

    /** The server's cursor for the next chat pull (server inv. 53); null before the first pull. */
    val chatCursor: String? get() = prefs.getString(K_CHAT_CURSOR, null)

    fun setChatCursor(cursor: String?) {
        prefs.edit { if (cursor == null) remove(K_CHAT_CURSOR) else putString(K_CHAT_CURSOR, cursor) }
    }

    private val _chatSeenAt = MutableStateFlow(prefs.getLong(K_CHAT_SEEN, 0L))

    /** When the driver last had the chat open: newer office messages are "new" (inv. 33). */
    val chatSeenAt: StateFlow<Long> = _chatSeenAt.asStateFlow()

    /** The first trip snapshot after sign-in is not news: no "new trip" notifications for it (inv. 34). */
    val tripsSnapshotTaken: Boolean get() = prefs.getBoolean(K_SNAPSHOT, false)

    private val _clockWrong = MutableStateFlow(false)
    val clockWrong: StateFlow<Boolean> = _clockWrong.asStateFlow()

    fun setIdentity(identity: Identity) {
        prefs.edit(commit = true) {
            putString(K_DRIVER, identity.driverId)
            putString(K_NAME, identity.driverName)
            putString(K_COMPANY, identity.companyName)
            putString(K_DEVICE, identity.deviceId)
            remove(K_REVOKED_DRIVER)
            remove(K_REVOKED_AT)
        }
        _identity.value = identity
        _revocation.value = null
    }

    fun markRevoked(at: Long) {
        val current = _identity.value
        prefs.edit(commit = true) {
            remove(K_DRIVER); remove(K_NAME); remove(K_COMPANY); remove(K_DEVICE); remove(K_PROFILE)
            if (current != null) {
                putString(K_REVOKED_DRIVER, current.driverId)
                putLong(K_REVOKED_AT, at)
            }
        }
        _identity.value = null
        _profile.value = null
        _revocation.value = current?.let { Revocation(it.driverId, at) }
    }

    fun clearRevocation() {
        prefs.edit(commit = true) { remove(K_REVOKED_DRIVER).remove(K_REVOKED_AT) }
        _revocation.value = null
    }

    private val _brand = MutableStateFlow(readJson(K_BRAND, Brand.serializer()))

    /** The company's mark after sign-in, as the last sync brought it (android/SPEC inv. 42). */
    val brand: StateFlow<Brand?> = _brand.asStateFlow()

    fun setBrand(brand: Brand?) {
        writeJson(K_BRAND, Brand.serializer(), brand)
        _brand.value = brand
    }

    private val _checklist = MutableStateFlow(readJson(K_CHECKLIST, ChecklistTemplateDto.serializer()))

    /** The company's pre-trip check as the last sync brought it; null without one (inv. 38). */
    val checklist: StateFlow<ChecklistTemplateDto?> = _checklist.asStateFlow()

    fun setChecklist(template: ChecklistTemplateDto?) {
        writeJson(K_CHECKLIST, ChecklistTemplateDto.serializer(), template)
        _checklist.value = template
    }

    private val _hoursEnabled = MutableStateFlow(prefs.getBoolean(K_HOURS, false))

    /** The last `GET /hours` said `enabled: true`: „Ore“ shows in the tab bar (android/SPEC inv. 48). */
    val hoursEnabled: StateFlow<Boolean> = _hoursEnabled.asStateFlow()

    fun setHoursEnabled(on: Boolean) {
        if (_hoursEnabled.value == on) return
        prefs.edit { putBoolean(K_HOURS, on) }
        _hoursEnabled.value = on
    }

    private val _hoursRejected = MutableStateFlow(
        prefs.getString(K_HOURS_REJECTED, null)?.let { name -> HoursRejection.entries.firstOrNull { it.name == name } },
    )

    /** The server answered CONFLICT to a punch or to the month's answer: told once, and not tried again. */
    val hoursRejected: StateFlow<HoursRejection?> = _hoursRejected.asStateFlow()

    fun setHoursRejected(kind: HoursRejection?) {
        prefs.edit { if (kind == null) remove(K_HOURS_REJECTED) else putString(K_HOURS_REJECTED, kind.name) }
        _hoursRejected.value = kind
    }

    fun setProfile(profile: ProfileDto) {
        writeJson(K_PROFILE, ProfileDto.serializer(), profile)
        _profile.value = profile
    }

    fun setDemo(on: Boolean) {
        prefs.edit(commit = true) { putBoolean(K_DEMO, on) }
        _demo.value = on
    }

    fun setMustChangePassword(on: Boolean) {
        prefs.edit(commit = true) { putBoolean(K_MUST_CHANGE, on) }
        _mustChangePassword.value = on
    }

    fun setTheme(mode: ThemeMode) {
        prefs.edit(commit = true) { putString(K_THEME, mode.name) }
        _theme.value = mode
    }

    fun setChatSeen(at: Long) {
        if (at <= _chatSeenAt.value) return
        prefs.edit { putLong(K_CHAT_SEEN, at) }
        _chatSeenAt.value = at
    }

    fun markTripsSnapshot() {
        if (!tripsSnapshotTaken) prefs.edit { putBoolean(K_SNAPSHOT, true) }
    }

    /** Firebase's public details from the server (inv. 35); null — the server has none, Firebase stays off. */
    val pushConfig: PushConfigDto? get() = readJson(K_PUSH_CONFIG, PushConfigDto.serializer())

    fun setPushConfig(config: PushConfigDto?) = writeJson(K_PUSH_CONFIG, PushConfigDto.serializer(), config)

    /** The phone's push id (Firebase Installation ID), as the messaging service last received it (inv. 35). */
    val pushId: String? get() = prefs.getString(K_PUSH_ID, null)

    fun setPushId(id: String?) {
        prefs.edit(commit = true) { if (id == null) remove(K_PUSH_ID) else putString(K_PUSH_ID, id) }
    }

    /** When the registration was last asked for; it is renewed once a day at most. */
    val pushAskedAt: Long get() = prefs.getLong(K_PUSH_ASKED, 0L)

    fun markPushAsked(at: Long) {
        prefs.edit { putLong(K_PUSH_ASKED, at) }
    }

    /**
     * Whether this device already gave the server this push id. Only a hash of the pair is kept: the question is
     * "same as before?".
     */
    fun pushSentFor(deviceId: String, id: String): Boolean = prefs.getString(K_PUSH_SENT, null) == pushMark(deviceId, id)

    fun markPushSent(deviceId: String, id: String) {
        prefs.edit { putString(K_PUSH_SENT, pushMark(deviceId, id)) }
    }

    private fun pushMark(deviceId: String, id: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest("$deviceId\n$id".toByteArray()).joinToString("") { "%02x".format(it) }

    fun setClockWrong(wrong: Boolean) {
        _clockWrong.value = wrong
    }

    fun clear() {
        val theme = _theme.value
        prefs.edit(commit = true) {
            clear()
            putString(K_THEME, theme.name)
        }
        _demo.value = false
        _mustChangePassword.value = false
        _chatSeenAt.value = 0L
        _notificationsAsked.value = false
        _checklist.value = null
        _hoursEnabled.value = false
        _hoursRejected.value = null
        _brand.value = null
        _identity.value = null
        _profile.value = null
        _revocation.value = null
    }

    private fun readIdentity(): Identity? {
        val driver = prefs.getString(K_DRIVER, null) ?: return null
        return Identity(
            driverId = driver,
            driverName = prefs.getString(K_NAME, null).orEmpty(),
            companyName = prefs.getString(K_COMPANY, null).orEmpty(),
            deviceId = prefs.getString(K_DEVICE, null).orEmpty(),
        )
    }

    /** A stored copy that this version cannot read is treated as missing: the next sync writes it again. */
    private fun <T> readJson(key: String, serializer: KSerializer<T>): T? {
        val raw = prefs.getString(key, null) ?: return null
        return try {
            RottaJson.decodeFromString(serializer, raw)
        } catch (_: SerializationException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    private fun <T : Any> writeJson(key: String, serializer: KSerializer<T>, value: T?) {
        prefs.edit { if (value == null) remove(key) else putString(key, RottaJson.encodeToString(serializer, value)) }
    }

    private fun readRevocation(): Revocation? {
        val driver = prefs.getString(K_REVOKED_DRIVER, null) ?: return null
        return Revocation(driver, prefs.getLong(K_REVOKED_AT, 0L))
    }

    private companion object {
        const val K_PUSH_SENT = "pushSent"
        const val K_PUSH_CONFIG = "pushConfig"
        const val K_CHAT_CURSOR = "chatCursor"
        const val K_NOTIF_ASKED = "notificationsAsked"
        const val K_PUSH_ID = "pushId"
        const val K_PUSH_ASKED = "pushAskedAt"
        const val K_DRIVER = "driverId"
        const val K_NAME = "driverName"
        const val K_COMPANY = "companyName"
        const val K_DEVICE = "deviceId"
        const val K_PROFILE = "profile"
        const val K_CHECKLIST = "checklist"
        const val K_BRAND = "brand"
        const val K_REVOKED_DRIVER = "revokedDriverId"
        const val K_REVOKED_AT = "revokedAt"
        const val K_DEMO = "demo"
        const val K_MUST_CHANGE = "mustChangePassword"
        const val K_THEME = "theme"
        const val K_CHAT_SEEN = "chatSeenAt"
        const val K_SNAPSHOT = "tripsSnapshot"
        const val K_HOURS = "hoursEnabled"
        const val K_HOURS_REJECTED = "hoursRejected"
    }
}
