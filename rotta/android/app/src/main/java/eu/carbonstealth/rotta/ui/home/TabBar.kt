package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.glass

/** The order the owner asked for (android/SPEC inv. 46, 48): Fermate · Commesse · Ore · Documenti · Opzioni. */
enum class Tab(val icon: String, val label: Int) {
    STOPS(Icons.PinDrop, R.string.tab_stops),
    COMMESSE(Icons.Inventory2, R.string.tab_commesse),
    /** Only when the server turned the hours on for the company (inv. 48). */
    HOURS(Icons.Schedule, R.string.tab_hours),
    DOCUMENTS(Icons.FolderOpen, R.string.tab_documents),
    OPTIONS(Icons.Settings, R.string.tab_options),
    ;

    companion object {
        /** The app opens on Fermate (inv. 46). */
        val START = STOPS
    }
}

/**
 * Floating glass tab bar; the selected tab is a brighter inner pill (state also announced by TalkBack). With large
 * text (inv. 26) four labels do not fit a phone's width: only the selected tab keeps its label, twice as wide, and
 * the others show their icon, with the label still read by TalkBack — Material's "label on the selected item only".
 */
@Composable
fun TabBar(current: Tab, onSelect: (Tab) -> Unit, modifier: Modifier = Modifier, hours: Boolean = false) {
    val label = stringResource(R.string.tabs_label)
    val large = LocalDensity.current.fontScale >= LARGE_TEXT
    Row(
        modifier.fillMaxWidth().heightIn(min = 66.dp).glass(RoundedCornerShape(33.dp), LocalBackdrop.current)
            .padding(6.dp).selectableGroup().semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Tab.entries.filter { hours || it != Tab.HOURS }.forEach { tab ->
            val on = tab == current
            val name = stringResource(tab.label)
            val shown = on || !large
            Column(
                Modifier.weight(if (large && on) 2f else 1f).heightIn(min = 54.dp).clip(RoundedCornerShape(27.dp))
                    .background(if (on) Palette.Selected else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(tab) }
                    .semantics {
                        selected = on
                        if (!shown) contentDescription = name
                    }
                    .padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Glyph(tab.icon, size = 24.dp, tint = if (on) Palette.Text else Palette.TextMid)
                if (shown) {
                    val style = RottaType.Caption.copy(color = if (on) Palette.Text else Palette.TextMid, fontWeight = if (on) RottaType.Label.fontWeight else null)
                    BasicText(
                        name,
                        // Clear of the pill's rounded ends, which would cut the first and last letters.
                        modifier = Modifier.padding(horizontal = 8.dp),
                        style = style,
                        // One line; a word too long for the tab overflows it, and autoSize shrinks it to fit.
                        maxLines = 1,
                        overflow = TextOverflow.Clip,
                        autoSize = TextAutoSize.StepBased(minFontSize = MIN_LABEL, maxFontSize = style.fontSize),
                    )
                }
            }
        }
    }
}

private val MIN_LABEL = 9.sp

/** From 130 % text the unselected tabs show their icon only. */
private const val LARGE_TEXT = 1.3f
