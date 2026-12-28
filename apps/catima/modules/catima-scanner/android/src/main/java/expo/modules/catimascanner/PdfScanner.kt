// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.ParcelFileDescriptor
import androidx.core.graphics.createBitmap
import java.io.File
import kotlin.math.roundToInt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

// PDFは権限のない別プロセスに、選択したファイルの読み取り用記述子だけを渡す。
internal suspend fun scanPdf(context: Context, file: File): List<Code> {
  val result = CompletableDeferred<List<Code>>()
  fun fail() { result.completeExceptionally(IllegalArgumentException()) }
  val reply = Messenger(Handler(Looper.getMainLooper()) { message ->
    val items = message.data.getStringArrayList("codes")
    if (items == null || items.size % 3 != 0) {
      fail()
    } else {
      result.complete(items.chunked(3).map { (type, data, page) ->
        mapOf("type" to type, "data" to data, "page" to page)
      })
    }
    true
  })
  ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
    val connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName, service: IBinder) {
        val request = Message.obtain().apply {
          replyTo = reply
          data = Bundle().apply { putParcelable("file", fd) }
        }
        runCatching { Messenger(service).send(request) }.onFailure { fail() }
      }
      override fun onServiceDisconnected(name: ComponentName) = fail()
      override fun onNullBinding(name: ComponentName) = fail()
      override fun onBindingDied(name: ComponentName) = fail()
    }
    val intent = Intent(context, PdfScanner::class.java)
    check(context.bindService(intent, connection, Context.BIND_AUTO_CREATE))
    try {
      return requireNotNull(withTimeoutOrNull(45000L) { result.await() })
    } finally {
      context.unbindService(connection)
    }
  }
}

class PdfScanner : Service() {
  private val worker = HandlerThread("CardPdf")

  override fun onCreate() {
    super.onCreate()
    worker.start()
  }

  override fun onDestroy() {
    worker.quitSafely()
    super.onDestroy()
  }

  @Suppress("DEPRECATION")
  override fun onBind(intent: Intent): IBinder = Messenger(Handler(worker.looper) { request ->
    val response = Message.obtain()
    try {
      val file = requireNotNull(request.data.getParcelable<ParcelFileDescriptor>("file"))
      val codes = file.use { PdfRenderer(it).use(::scanPages) }
      response.data = Bundle().apply { putStringArrayList("codes", codes) }
    } catch (_: Exception) {
      // 壊れたPDFやロック中の文書では、途中のページの結果を使わない。
    }
    runCatching { request.replyTo.send(response) }
    true
  }).binder
}

private fun scanPages(pdf: PdfRenderer): ArrayList<String> {
  require(pdf.pageCount in 1..20)
  val items = arrayListOf<String>()
  val seen = mutableSetOf<Code>()
  for (i in 0 until pdf.pageCount) {
    pdf.openPage(i).use { page ->
      require(page.width > 0 && page.height > 0)
      val scale = 1920.0 / maxOf(page.width, page.height)
      val width = (page.width * scale).roundToInt().coerceAtLeast(1)
      val height = (page.height * scale).roundToInt().coerceAtLeast(1)
      val bitmap = createBitmap(width, height)
      try {
        bitmap.eraseColor(Color.WHITE)
        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
        for (code in decodeBitmap(bitmap)) {
          if (!seen.add(code)) continue
          val value = code.getValue("data")
          require(seen.size <= 32 && value.length <= 4096)
          items.add(code.getValue("type"))
          items.add(value)
          items.add((i + 1).toString())
        }
      } finally {
        bitmap.recycle()
      }
    }
  }
  return items
}
