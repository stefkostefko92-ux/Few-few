package eu.carbonstealth.rotta.ui.components

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.route.RouteEstimate
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** "41,2 km · circa 46 min" from here, or the planned leg from the previous stop (android/SPEC inv. 39). */
@Composable
fun RouteLine(estimate: RouteEstimate, modifier: Modifier = Modifier) {
    val locale = LocalConfiguration.current.locales[0]
    val km = UiFormat.km(estimate.distanceM, locale)
    val time = UiFormat.duration(LocalResources.current, estimate.durationS * 1000L)
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Glyph(Icons.Route, size = 20.dp, tint = if (estimate.live) Palette.AmberSoft else Palette.TextDim)
        Spacer(Modifier.width(8.dp))
        Text(
            stringResource(if (estimate.live) R.string.route_live else R.string.route_planned, km, time),
            style = if (estimate.live) RottaType.BodyStrong else RottaType.Body.copy(color = Palette.TextMid),
        )
    }
}
