package eu.carbonstealth.rotta.ui.hours

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.core.HoursInfoText
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.components.PrimaryButton
import eu.carbonstealth.rotta.net.HoursInfoDto
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/**
 * The information the law asks for before the punches (art. 13 GDPR; art. 4 c. 2–3 L. 300/1970; art. 1-bis D.Lgs.
 * 152/1997), from the company's own data. [read] false: only „Ho letto“ (or „Aggiorna l'app“ when the server asks
 * for a newer text, server inv. 93); true: a reading, with „Chiudi“. What is recorded follows the sources the company
 * counts; the disciplinary use shows the day it applies from.
 */
@Composable
internal fun InfoCard(info: HoursInfoDto, read: Boolean, openNotice: (String) -> Unit, done: () -> Unit) {
    GlassPanel(Modifier.fillMaxWidth(), corner = 28.dp, sheen = true) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Glyph(Icons.Info, size = 30.dp, tint = Palette.Ice)
            Text(stringResource(R.string.hours_info_title), style = RottaType.Title, modifier = Modifier.semantics { heading() })
            InfoPart(R.string.hi_controller_h) {
                val dpo = info.dpo?.let { stringResource(R.string.hi_dpo, it) }
                val line = listOfNotNull(info.controller.takeIf { it.isNotBlank() }, info.address, info.contact).joinToString(", ")
                Text(listOfNotNull(line.takeIf { it.isNotEmpty() }, dpo).joinToString(" · "), style = RottaType.Body.copy(color = Palette.Text))
            }
            InfoPart(R.string.hi_what_h) {
                val parts = listOfNotNull(
                    R.string.hi_what_app.takeIf { info.sources.app },
                    R.string.hi_what_tacho.takeIf { info.sources.tacho },
                    R.string.hi_what_both.takeIf { info.sources.app && info.sources.tacho },
                    R.string.hi_what_fix,
                )
                Text(parts.map { stringResource(it) }.joinToString(" "), style = RottaType.Body.copy(color = Palette.Text))
            }
            InfoPart(R.string.hi_why_h) { Text(stringResource(R.string.hi_why), style = RottaType.Body.copy(color = Palette.Text)) }
            InfoPart(R.string.hi_use_h) {
                Text(stringResource(if (info.disciplinary) R.string.hi_use_disciplinary else R.string.hi_use_not), style = RottaType.Body.copy(color = Palette.Text))
                if (info.disciplinary) {
                    val locale = LocalConfiguration.current.locales[0]
                    sinceLabel(info.disciplinarySince, locale)?.let { Text(stringResource(R.string.hi_use_since, it), style = RottaType.Body.copy(color = Palette.Text)) }
                }
            }
            // What is kept of an absence, only when the company records them (android/SPEC inv. 49).
            if (info.absences) InfoPart(R.string.hi_absences_h) { Text(stringResource(R.string.hi_absences), style = RottaType.Body.copy(color = Palette.Text)) }
            // Business trips: only stops and shift times, never GPS positions; measured from the base (android/SPEC inv. 50).
            if (info.trasferte) {
                InfoPart(R.string.hi_trasferte_h) {
                    Text(stringResource(R.string.hi_trasferte, info.base ?: "—"), style = RottaType.Body.copy(color = Palette.Text))
                    if (info.trasfertista == true) Text(stringResource(R.string.hi_trasfertista), style = RottaType.Body.copy(color = Palette.Text))
                }
            }
            InfoPart(R.string.hi_who_h) {
                Text(stringResource(R.string.hi_who), style = RottaType.Body.copy(color = Palette.Text))
                info.consultant?.let { Text(stringResource(R.string.hi_who_consultant, it), style = RottaType.Body.copy(color = Palette.Text)) }
            }
            InfoPart(R.string.hi_signals_h) { Text(stringResource(R.string.hi_signals), style = RottaType.Body.copy(color = Palette.Text)) }
            InfoPart(R.string.hi_month_h) { Text(stringResource(R.string.hi_month), style = RottaType.Body.copy(color = Palette.Text)) }
            InfoPart(R.string.hi_keep_h) {
                Text(pluralStringResource(R.plurals.hi_keep, info.retentionYears, info.retentionYears), style = RottaType.Body.copy(color = Palette.Text))
            }
            // Without a contact the server answers `enabled: false`; the company name is only the last resort.
            InfoPart(R.string.hi_rights_h) {
                Text(stringResource(R.string.hi_rights, info.contact ?: info.controller), style = RottaType.Body.copy(color = Palette.Text))
            }
            info.noticeUrl?.let { url ->
                InfoPart(R.string.hi_full_h) { GlassButton(stringResource(R.string.hi_full_open), null, { openNotice(url) }, Modifier.fillMaxWidth(), height = 48.dp) }
            }
            if (read) {
                GlassButton(stringResource(R.string.hours_notice_close), Icons.ArrowBack, done, Modifier.fillMaxWidth().padding(top = 6.dp), height = 56.dp)
            } else if (HoursInfoText.outdated(info.textRev)) {
                // This app shows an older text than the one the company's information asks for: no „Ho letto“.
                Text(stringResource(R.string.hours_info_update), style = RottaType.Body.copy(color = Palette.Text), modifier = Modifier.padding(top = 6.dp))
            } else {
                PrimaryButton(stringResource(R.string.hours_info_ack), Icons.Check, done, Modifier.fillMaxWidth().padding(top = 6.dp), height = 60.dp)
            }
        }
    }
}

/** „1 dicembre 2026“ in the driver's language; a date this version cannot read is left out, never invented. */
internal fun sinceLabel(day: String?, locale: java.util.Locale): String? =
    day?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        ?.let { DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(locale).format(it) }

@Composable
private fun InfoPart(title: Int, body: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(stringResource(title), style = RottaType.Label.copy(color = Palette.TextMid), modifier = Modifier.semantics { heading() })
        body()
    }
}
