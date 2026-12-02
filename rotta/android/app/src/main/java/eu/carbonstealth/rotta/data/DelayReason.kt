package eu.carbonstealth.rotta.data

import androidx.annotation.StringRes
import eu.carbonstealth.rotta.R

/** Why the driver will be late: the same five codes as the server (server inv. 57). */
enum class DelayReason(@param:StringRes val label: Int) {
    TRAFFIC(R.string.delay_reason_traffic),
    LOADING(R.string.delay_reason_loading),
    VEHICLE(R.string.delay_reason_vehicle),
    CUSTOMER(R.string.delay_reason_customer),
    OTHER(R.string.delay_reason_other),
    ;

    companion object {
        val MINUTES_RANGE = 5..600
        const val NOTE_MAX = 500

        /** The quick choices on the phone; the server accepts any value in [MINUTES_RANGE]. */
        val QUICK_MINUTES = listOf(15, 30, 45, 60, 90, 120)
    }
}
