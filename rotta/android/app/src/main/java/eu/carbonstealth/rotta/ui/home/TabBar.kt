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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.LocalBackdrop
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import eu.carbonstealth.rotta.ui.theme.glass

enum class Tab(val icon: String, val label: Int) {
    TODAY(Icons.Today, R.string.tab_today),
    STOPS(Icons.PinDrop, R.string.tab_stops),
    DOCUMENTS(Icons.FolderOpen, R.string.tab_documents),
    PRIVACY(Icons.ShieldPerson, R.string.tab_privacy),
}

/** Floating glass tab bar; the selected tab is a brighter inner pill (state also announced by TalkBack). */
@Composable
fun TabBar(current: Tab, onSelect: (Tab) -> Unit, modifier: Modifier = Modifier) {
    val label = stringResource(R.string.tabs_label)
    Row(
        modifier.fillMaxWidth().heightIn(min = 66.dp).glass(RoundedCornerShape(33.dp), LocalBackdrop.current)
            .padding(6.dp).selectableGroup().semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Tab.entries.forEach { tab ->
            val on = tab == current
            Column(
                Modifier.weight(1f).heightIn(min = 54.dp).clip(RoundedCornerShape(27.dp))
                    .background(if (on) Color.White.copy(alpha = 0.20f) else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(tab) }
                    .semantics { selected = on }
                    .padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Glyph(tab.icon, size = 24.dp, tint = if (on) Palette.Text else Palette.TextMid)
                Text(
                    stringResource(tab.label),
                    style = RottaType.Caption.copy(color = if (on) Palette.Text else Palette.TextMid, fontWeight = if (on) RottaType.Label.fontWeight else null),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
