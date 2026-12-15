package eu.carbonstealth.rotta.ui.home

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.net.ProfileDto
import eu.carbonstealth.rotta.ui.theme.Icons

/**
 * android/SPEC inv. 45 (server inv. 83): the route, the reasons for reading positions, disciplinary use. Each rule is
 * shown only when the server sent it (an older server sends none of them).
 */
@Composable
internal fun RouteRules(profile: ProfileDto) {
    profile.routeView?.let { shown ->
        val route = when {
            !shown -> R.string.rule_route_off
            profile.routeReconstruction == true -> R.string.rule_route_rebuilt
            else -> R.string.rule_route_points
        }
        Rule(if (shown) Icons.Visibility else Icons.VisibilityOff, stringResource(R.string.rule_route), stringResource(route))
    }
    profile.accessPurposes?.let { list ->
        val reasons = purposes(list).ifEmpty { stringResource(R.string.rule_purposes_none) }
        Rule(Icons.Rule, stringResource(R.string.rule_purposes), reasons)
    }
    profile.disciplinaryUse?.let { stated ->
        Rule(
            Icons.ShieldPerson,
            stringResource(R.string.rule_disciplinary),
            stringResource(if (stated) R.string.rule_disciplinary_yes else R.string.rule_disciplinary_no),
        )
    }
}

/**
 * The reasons as one sentence in the app language: the names are lower case, the first letter is raised. A reason
 * this version does not know (a newer server) is "another reason", once — never dropped, so the list is empty only
 * when the server sent none.
 */
@Composable
internal fun purposes(list: List<String>): String {
    val locale = LocalConfiguration.current.locales[0]
    val known = list.mapNotNull { purpose ->
        when (purpose) {
            "OPERATIONS" -> stringResource(R.string.purpose_OPERATIONS)
            "SAFETY" -> stringResource(R.string.purpose_SAFETY)
            "ASSET" -> stringResource(R.string.purpose_ASSET)
            "CUSTOMER_CLAIM" -> stringResource(R.string.purpose_CUSTOMER_CLAIM)
            else -> null
        }
    }
    val other = if (known.size < list.size) listOf(stringResource(R.string.purpose_other)) else emptyList()
    return (known + other).joinToString(", ").replaceFirstChar { it.titlecase(locale) }
}

/**
 * android/SPEC inv. 52 (server inv. 107): whether the company estimates the arrival at the stops and marks the arrival
 * close to a stop from the positions already accepted, with the radius and the clause that provides for it. Each line
 * only when the server sent the field (an older server sends none of them).
 */
@Composable
internal fun PositionUseRules(profile: ProfileDto) {
    val clause = clauseSuffix(profile.positionUseClause)
    profile.etaFromPositions?.let { on ->
        Rule(
            Icons.Schedule,
            stringResource(R.string.rule_eta),
            if (on) stringResource(R.string.rule_eta_on) + clause else stringResource(R.string.rule_eta_off),
        )
    }
    profile.arrivalDetection?.let { on ->
        // The radius travels with the flag; without it the app does not invent one.
        val radius = profile.arrivalRadiusM
        if (on && radius == null) return@let
        Rule(
            Icons.PinDrop,
            stringResource(R.string.rule_arrival),
            if (on && radius != null) stringResource(R.string.rule_arrival_on, radius) + clause
            else stringResource(R.string.rule_arrival_off),
        )
    }
}

/** The clause is the company's free text: its own final full stop is dropped, the string adds one; blank — nothing. */
@Composable
private fun clauseSuffix(raw: String?): String =
    raw?.trim()?.trimEnd('.')?.trim()?.takeIf { it.isNotBlank() }
        ?.let { " " + stringResource(R.string.rule_position_clause, it) }.orEmpty()

/** The provider as the driver knows it; one this version does not know is shown as the server sent it. */
internal fun telematicsProviderName(code: String): String = when (code) {
    "WEBFLEET" -> "Webfleet"
    "GEOTAB" -> "Geotab"
    else -> code
}

/**
 * android/SPEC inv. 53 (server inv. 109): whether positions may come from the truck's telematics device, from which
 * provider and under which clause. Shown only when the server sent the flag (an older server does not); "on" only when
 * the server also named the provider — the flag alone (module off, no account) reads nothing from the truck.
 */
@Composable
internal fun TelematicsRule(profile: ProfileDto) {
    if (profile.telematicsPositions == null) return
    val provider = profile.telematics?.provider?.let(::telematicsProviderName)
    Rule(
        Icons.LocalShipping,
        stringResource(R.string.rule_telematics),
        if (provider != null) stringResource(R.string.rule_telematics_on, provider) + clauseSuffix(profile.telematicsClause)
        else stringResource(R.string.rule_telematics_off),
    )
}
