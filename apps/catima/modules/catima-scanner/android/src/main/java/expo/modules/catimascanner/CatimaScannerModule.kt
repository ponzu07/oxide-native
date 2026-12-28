// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Process
import androidx.core.net.toUri
import com.google.zxing.DecodeHintType
import com.journeyapps.barcodescanner.CaptureActivity
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class CardCaptureActivity : CaptureActivity()

private class ScanContract : AppContextActivityResultContract<String, Code?> {
  override fun createIntent(context: Context, input: String): Intent =
    ScanOptions()
      .setCaptureActivity(CardCaptureActivity::class.java)
      .setOrientationLocked(false)
      .setDesiredBarcodeFormats(formats.map { it.name })
      // 2桁のITFより先にQR全体を探す。
      .addExtra(DecodeHintType.TRY_HARDER.name, true)
      .addExtra(DecodeHintType.RETURN_CODABAR_START_END.name, true)
      .addExtra(DecodeHintType.ALLOWED_LENGTHS.name, itfLengths)
      .setPrompt(input)
      .setBeepEnabled(false)
      .setBarcodeImageEnabled(false)
      .createScanIntent(context)

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Code? {
    if (resultCode != Activity.RESULT_OK || intent == null) return null
    val result = ScanIntentResult.parseActivityResult(resultCode, intent)
    return mapOf("type" to result.formatName, "data" to result.contents)
  }
}

class CatimaScannerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CatimaScanner")

    lateinit var launcher: AppContextActivityResultLauncher<String, Code?>
    RegisterActivityContracts {
      launcher = registerForActivityResult(ScanContract())
    }
    AsyncFunction("scanAsync") Coroutine { ->
      launcher.launch("バーコードを枠の中に合わせてください")
    }

    AsyncFunction("copySharedAsync") Coroutine { url: String, backup: Boolean ->
      withContext(Dispatchers.IO) {
        val context = requireNotNull(appContext.reactContext).applicationContext
        val uri = url.toUri()
        require(uri.scheme == "content" && !uri.authority.isNullOrBlank())
        val permission = context.checkUriPermission(
          uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION
        )
        require(permission == PackageManager.PERMISSION_GRANTED)
        val directory = File(appContext.cacheDirectory, "DocumentPicker")
        val limit = (if (backup) 64 else 32) * 1024 * 1024
        val copy = requireNotNull(context.contentResolver.openInputStream(uri)).use {
          copySharedFile(it, directory, limit)
        }
        Uri.fromFile(copy).toString()
      }
    }

    AsyncFunction("scanImageAsync") Coroutine { url: String ->
      withContext(Dispatchers.IO) {
        val bitmap = loadImage(document(url))
        try {
          decodeBitmap(bitmap)
        } finally {
          bitmap.recycle()
        }
      }
    }
    AsyncFunction("scanPdfAsync") Coroutine { url: String ->
      withContext(Dispatchers.IO) {
        scanPdf(requireNotNull(appContext.reactContext).applicationContext, document(url))
      }
    }
  }

  // ファイル選択時に作られた端末内の一時コピーだけを開く。
  private fun document(url: String): File {
    val uri = url.toUri()
    require(uri.scheme == "file")
    val file = File(requireNotNull(uri.path)).canonicalFile
    require(file.parentFile == File(appContext.cacheDirectory, "DocumentPicker").canonicalFile)
    require(file.length() in 1L..(32L * 1024 * 1024))
    return file
  }
}

private fun loadImage(file: File): Bitmap {
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(file.path, options)
  require(options.outWidth > 0 && options.outHeight > 0)
  options.inJustDecodeBounds = false
  options.inSampleSize = 1
  while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > 2048) {
    options.inSampleSize *= 2
  }
  return requireNotNull(BitmapFactory.decodeFile(file.path, options))
}

internal fun decodeBitmap(bitmap: Bitmap): List<Code> {
  val w = bitmap.width
  val h = bitmap.height
  val pixels = IntArray(w * h)
  bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
  return decodeImage(w, h, pixels)
}
