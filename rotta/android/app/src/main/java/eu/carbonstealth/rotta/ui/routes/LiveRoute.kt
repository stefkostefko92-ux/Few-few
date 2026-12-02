package eu.carbonstealth.rotta.ui.routes

import android.annotation.SuppressLint
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import eu.carbonstealth.rotta.data.StopView
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.route.RouteRepository
import eu.carbonstealth.rotta.tracking.LocationPermission
import eu.carbonstealth.rotta.ui.AppViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.tasks.await

/**
 * Km and time to [stop] for the screen (android/SPEC inv. 39). Live only while the trip is being shared
 * ([live]: an open, not paused session — the driver already agreed to share the position for the trip); the
 * position is asked on screen only, sent once and kept nowhere. Otherwise the planned leg.
 */
@Composable
fun rememberRoute(app: AppViewModel, stop: StopView?, live: Boolean): RouteEstimate? {
    val ctx = LocalContext.current
    var now by remember(stop?.id) { mutableStateOf<RouteEstimate?>(null) }
    val allowed = LocationPermission.hasFine(ctx) || LocationPermission.hasCoarseOnly(ctx)
    LaunchedEffect(stop?.id, live, allowed) {
        now = null
        val id = stop?.id ?: return@LaunchedEffect
        if (!live || !allowed) return@LaunchedEffect
        val fused = LocationServices.getFusedLocationProviderClient(ctx)
        while (true) {
            now = try {
                @SuppressLint("MissingPermission") // checked above: allowed
                val here = fused.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, CancellationTokenSource().token).await()
                here?.let { app.liveRoute(id, it.latitude, it.longitude) } ?: now
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                now
            }
            delay(RouteRepository.TTL_MS)
        }
    }
    return now ?: stop?.let { RouteRepository.planned(it.legDistanceM, it.legDurationS) }
}
