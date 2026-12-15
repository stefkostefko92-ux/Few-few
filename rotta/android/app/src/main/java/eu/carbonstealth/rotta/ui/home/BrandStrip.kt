package eu.carbonstealth.rotta.ui.home

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import eu.carbonstealth.rotta.data.Brand
import eu.carbonstealth.rotta.ui.theme.BrandInk
import eu.carbonstealth.rotta.ui.theme.Palette
import eu.carbonstealth.rotta.ui.theme.RottaType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** The company's mark on "Oggi" (android/SPEC inv. 42). */
@Immutable
data class BrandUi(val name: String, val color: Color?, val logo: ImageBitmap?)

/** The checked logo file, decoded off the main thread; null while loading or without one. */
@Composable
fun rememberBrand(brand: Brand?, file: (String) -> File): BrandUi? {
    val sha = brand?.logoSha
    val logo by produceState<ImageBitmap?>(null, sha) {
        value = sha?.let { s -> withContext(Dispatchers.IO) { BitmapFactory.decodeFile(file(s).path)?.asImageBitmap() } }
    }
    return brand?.let { BrandUi(it.name, BrandInk.parse(it.color), logo) }
}

/** Logo — or the initials on the company's colour — and the name. The name is the text TalkBack reads. */
@Composable
fun BrandStrip(brand: BrandUi, modifier: Modifier = Modifier) {
    Row(modifier.padding(top = 8.dp, start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        val mark = Modifier.size(28.dp).clearAndSetSemantics {}
        if (brand.logo != null) {
            Image(brand.logo, contentDescription = null, contentScale = ContentScale.Fit, modifier = mark.clip(RoundedCornerShape(8.dp)))
        } else {
            val bg = brand.color
            Box(mark.clip(CircleShape).background(bg ?: Palette.Well), contentAlignment = Alignment.Center) {
                Text(
                    BrandInk.initials(brand.name),
                    style = RottaType.Caption.copy(color = bg?.let(BrandInk::on) ?: Palette.Text, fontWeight = FontWeight.Bold, fontSize = 11.sp),
                )
            }
        }
        Spacer(Modifier.width(8.dp))
        Text(brand.name, style = RottaType.Caption, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
