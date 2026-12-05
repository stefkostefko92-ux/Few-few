package eu.carbonstealth.rotta.ui.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.ProofEntity
import eu.carbonstealth.rotta.ui.UiFormat
import eu.carbonstealth.rotta.ui.components.GlassButton
import eu.carbonstealth.rotta.ui.theme.GlassPanel
import eu.carbonstealth.rotta.ui.theme.Glyph
import eu.carbonstealth.rotta.ui.theme.Icons
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType

/** Today's photos, scans and signatures and whether they reached the office. */
@Composable
fun DocumentsContent(
    proofs: List<ProofEntity>,
    stopNames: Map<String, String>,
    modifier: Modifier = Modifier,
    openChat: () -> Unit = {},
) {
    LazyColumn(modifier.fillMaxSize(), contentPadding = PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Text(stringResource(R.string.docs_title), style = RottaType.Title, modifier = Modifier.padding(start = 8.dp, top = 8.dp, bottom = 4.dp).semantics { heading() })
        }
        if (proofs.isEmpty()) item { EmptySlab(stringResource(R.string.docs_title), stringResource(R.string.docs_empty), Icons.FolderOpen) }
        items(proofs, key = { it.id }) { p ->
            val (icon, kind) = when (p.kind) {
                "SCAN" -> Icons.DocumentScanner to R.string.proof_scan
                "SIGNATURE" -> Icons.Draw to R.string.proof_signature
                else -> Icons.PhotoCamera to R.string.proof_photo
            }
            val (stateIcon, stateTint, state) = when (p.state) {
                ProofEntity.SENT -> Triple(Icons.CloudDone, Palette.Ok, R.string.proof_sent)
                ProofEntity.REJECTED -> Triple(Icons.Error, Palette.Danger, R.string.proof_rejected)
                else -> Triple(Icons.CloudSync, Palette.Ice, R.string.proof_pending)
            }
            GlassPanel(Modifier.fillMaxWidth(), corner = 24.dp) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Glyph(icon, size = 26.dp, tint = Palette.SkyTop)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(kind), style = RottaType.BodyStrong)
                            Text(listOfNotNull(UiFormat.time(p.createdAt), stopNames[p.stopId]).joinToString(", "), style = RottaType.Caption)
                        }
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Glyph(stateIcon, size = 22.dp, tint = stateTint)
                            Text(stringResource(state), style = RottaType.Caption.copy(color = stateTint))
                        }
                    }
                    // The office will never get this one (inv. 23): say so and give the way to tell them.
                    if (p.state == ProofEntity.REJECTED) {
                        Text(stringResource(R.string.proof_rejected_hint), style = RottaType.Body)
                        GlassButton(stringResource(R.string.chat_placeholder), Icons.Forum, openChat, Modifier.fillMaxWidth())
                    }
                }
            }
        }
        item { Spacer(Modifier.padding(bottom = 88.dp)) }
    }
}
