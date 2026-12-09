package eu.carbonstealth.rotta.data

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.exifinterface.media.ExifInterface
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File

/** android/SPEC inv. 22: no EXIF (so no GPS) leaves the phone, and no picture over 2048 px. */
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class ImageNormalizerTest {
    private fun jpegWithGps(width: Int, height: Int): ByteArray {
        val bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF336699.toInt()) }
        val file = File.createTempFile("photo", ".jpg")
        file.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        ExifInterface(file.absolutePath).apply {
            setLatLong(44.4948871, 11.3426163)
            setAttribute(ExifInterface.TAG_MAKE, "PhoneMaker")
            saveAttributes()
        }
        return file.readBytes().also { file.delete() }
    }

    @Test fun `the location in the photo is gone`() {
        val input = jpegWithGps(800, 600)
        assertNotNull("fixture has GPS", ExifInterface(ByteArrayInputStream(input)).latLong)
        val out = ImageNormalizer.normalizeJpeg(input)!!
        val exif = ExifInterface(ByteArrayInputStream(out))
        assertNull(exif.latLong)
        assertNull(exif.getAttribute(ExifInterface.TAG_MAKE))
    }

    @Test fun `large pictures are scaled to 2048 on the long side`() {
        val out = ImageNormalizer.normalizeJpeg(jpegWithGps(4096, 3072))!!
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(out, 0, out.size, opts)
        assertEquals(2048, maxOf(opts.outWidth, opts.outHeight))
    }

    @Test fun `garbage is refused`() {
        assertNull(ImageNormalizer.normalizeJpeg(ByteArray(10) { 1 }))
        assertNull(ImageNormalizer.normalizeJpeg(ByteArray(0)))
    }

    @Test fun `a signature becomes a PNG`() {
        val bmp = Bitmap.createBitmap(200, 80, Bitmap.Config.ARGB_8888)
        val png = ImageNormalizer.signaturePng(bmp)
        assertTrue(png.size > 8 && png[1] == 'P'.code.toByte() && png[2] == 'N'.code.toByte())
        assertEquals(0, ByteArrayOutputStream().size())
    }
}
