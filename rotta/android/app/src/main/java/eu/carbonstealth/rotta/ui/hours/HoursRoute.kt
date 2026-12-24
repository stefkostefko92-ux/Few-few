package eu.carbonstealth.rotta.ui.hours

import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.data.HoursRepository
import eu.carbonstealth.rotta.ui.AppViewModel
import kotlinx.coroutines.launch

/** „Ore“ wired to its ViewModel: reads on opening, hands the downloaded sheet to the phone's PDF viewer. */
@Composable
fun HoursRoute(app: AppViewModel, modifier: Modifier = Modifier) {
    val vm: HoursViewModel = viewModel { app.hoursViewModel() }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    LifecycleResumeEffect(Unit) {
        vm.refresh()
        onPauseOrDispose { }
    }
    val actions = HoursActions(
        acknowledge = vm::acknowledge,
        punch = vm::punch,
        previousMonth = vm::previousMonth,
        nextMonth = vm::nextMonth,
        confirm = vm::confirm,
        dispute = vm::dispute,
        download = {
            scope.launch {
                when (val r = vm.download()) {
                    null -> Unit
                    is HoursRepository.Pdf.Ready -> open(ctx, r, app)
                    HoursRepository.Pdf.NotClosed -> app.say(R.string.hours_pdf_not_closed)
                    HoursRepository.Pdf.Failed -> app.say(R.string.hours_pdf_failed)
                }
            }
        },
        dismissRejected = vm::dismissRejected,
        requestAbsence = vm::requestAbsence,
        noticeAbsence = vm::noticeAbsence,
        cancelAbsence = vm::cancelAbsence,
        openNotice = { url -> openNotice(ctx, url) },
    )
    val infoRequested by app.hoursInfoRequested.collectAsStateWithLifecycle()
    HoursContent(ui, actions, modifier, openInfo = infoRequested, infoShown = { app.hoursInfoRequested.value = false })
}

/** Through the FileProvider, from the cache folder only: the viewer gets a read grant for this one file. */
private fun openNotice(ctx: android.content.Context, url: String) {
    val uri = url.toUri()
    if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) return
    try {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, uri))
    } catch (_: ActivityNotFoundException) {
    }
}

private fun open(ctx: android.content.Context, pdf: HoursRepository.Pdf.Ready, app: AppViewModel) {
    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.files", pdf.file)
    val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    try {
        ctx.startActivity(view)
    } catch (_: ActivityNotFoundException) {
        app.say(R.string.hours_pdf_none)
    }
}
