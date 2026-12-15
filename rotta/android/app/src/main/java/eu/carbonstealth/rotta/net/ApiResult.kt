package eu.carbonstealth.rotta.net

/** The answer of one API call, without exceptions for the expected cases. */
sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>

    /** The server answered with an error status and, when present, its `{ error }` code. */
    data class Failure(val status: Int, val code: String?) : ApiResult<Nothing>

    /** No usable device session: not activated or revoked (android/SPEC inv. 4). */
    data object Unauthorized : ApiResult<Nothing>

    /** No network, a timeout, or the server waits for the password change (android/SPEC inv. 30): try again later. */
    data object Offline : ApiResult<Nothing>
}
