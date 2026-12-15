package eu.carbonstealth.rotta.data

import android.content.Context
import eu.carbonstealth.rotta.core.ServerClock
import eu.carbonstealth.rotta.net.ApiResult
import eu.carbonstealth.rotta.net.DriverApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

/** Photos, scans and signatures kept in app-private storage until the server has them (android/SPEC inv. 23). */
class ProofRepository(context: Context, private val db: RottaDatabase, private val clock: ServerClock) {
    private val dir = File(context.filesDir, "proofs").apply { mkdirs() }

    fun forStop(stopId: String): Flow<List<ProofEntity>> = db.proofs().observeForStop(stopId)

    fun since(from: Long): Flow<List<ProofEntity>> = db.proofs().observeSince(from)

    /** A file the camera app may write into (shared through the FileProvider only for that capture). */
    fun newCaptureFile(): File = File(dir, "$CAPTURE_PREFIX${UUID.randomUUID()}.jpg")

    suspend fun addJpeg(stopId: String, kind: String, raw: ByteArray): Boolean = withContext(Dispatchers.Default) {
        val clean = ImageNormalizer.normalizeJpeg(raw) ?: return@withContext false
        store(stopId, kind, clean, "jpg", "image/jpeg")
        true
    }

    suspend fun addFromCapture(stopId: String, capture: File): Boolean {
        val ok = try {
            addJpeg(stopId, "PHOTO", withContext(Dispatchers.IO) { capture.readBytes() })
        } catch (_: java.io.IOException) {
            false
        }
        capture.delete()
        return ok
    }

    /** The id of the stored signature, so a close that did not go through can take it back ([discard]). */
    suspend fun addSignature(stopId: String, png: ByteArray): String = store(stopId, "SIGNATURE", png, "png", "image/png")

    /** Removes a proof that was never sent (the row and the file). */
    suspend fun discard(id: String) {
        val p = db.proofs().byId(id) ?: return
        db.proofs().delete(id)
        withContext(Dispatchers.IO) { File(dir, p.fileName).delete() }
    }

    private suspend fun store(stopId: String, kind: String, bytes: ByteArray, ext: String, mime: String): String {
        val id = UUID.randomUUID().toString()
        val name = "$id.$ext"
        withContext(Dispatchers.IO) { File(dir, name).writeBytes(bytes) }
        db.proofs().insert(ProofEntity(id, stopId, kind, name, mime, clock.now()))
        return id
    }

    /** Whether the file of a stored proof is still on the phone. */
    suspend fun fileExists(id: String): Boolean {
        val p = db.proofs().byId(id) ?: return false
        return withContext(Dispatchers.IO) { File(dir, p.fileName).exists() }
    }

    /**
     * Sends the pending proofs; false when the network asks to stop and retry later. A proof is evidence: it is
     * dropped only when the answer says the image can never be accepted or its stop is gone ([neverAccepted]);
     * any other answer (no subscription, forbidden for now, conflict, rate limit, server error) keeps it.
     */
    suspend fun upload(api: DriverApi): Boolean {
        sweepCaptures()
        for (p in db.proofs().pending()) {
            val file = File(dir, p.fileName)
            if (!file.exists()) {
                db.proofs().setState(p.id, ProofEntity.REJECTED)
                continue
            }
            val bytes = withContext(Dispatchers.IO) { file.readBytes() }
            when (val r = api.uploadImage(p.stopId, p.kind, bytes, p.mime, clientId = p.id)) {
                is ApiResult.Ok -> {
                    db.proofs().setState(p.id, ProofEntity.SENT)
                    file.delete()
                }
                is ApiResult.Failure -> if (neverAccepted(r.status, r.code)) {
                    db.proofs().setState(p.id, ProofEntity.REJECTED)
                    file.delete()
                } else {
                    return false
                }
                ApiResult.Offline, ApiResult.Unauthorized -> return false
            }
        }
        db.proofs().purgeSettled(clock.now() - KEEP_SETTLED_MS)
        return true
    }

    fun wipeFiles() {
        dir.listFiles()?.forEach { it.delete() }
    }

    /**
     * Removes camera files left behind when the app was closed while the camera was open. They are full-size JPEGs
     * that may carry the GPS position in their EXIF; one older than an hour is no longer awaited by any screen.
     */
    suspend fun sweepCaptures(now: Long = System.currentTimeMillis()) = withContext(Dispatchers.IO) {
        dir.listFiles { f -> f.name.startsWith(CAPTURE_PREFIX) && now - f.lastModified() > CAPTURE_TTL_MS }
            ?.forEach { it.delete() }
    }

    internal companion object {
        const val KEEP_SETTLED_MS = 2 * 86_400_000L
        const val CAPTURE_PREFIX = "capture-"
        const val CAPTURE_TTL_MS = 3_600_000L

        /** Bad request, too large, wrong type, unreadable. */
        val NEVER_ACCEPTED = setOf(400, 413, 415, 422)

        /**
         * A 404 counts only with the server's own code (the stop moved to another driver or was deleted): a not-found
         * page from a proxy during a deploy says nothing about the stop and must not cost the evidence.
         */
        fun neverAccepted(status: Int, code: String?): Boolean =
            status in NEVER_ACCEPTED || (status == 404 && code == "NOT_FOUND")
    }
}
