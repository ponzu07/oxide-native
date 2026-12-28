// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimabackup

import android.app.Activity
import android.app.AlertDialog
import android.graphics.BitmapFactory
import android.os.Build
import android.text.InputType
import android.text.TextUtils
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import android.widget.LinearLayout
import androidx.core.net.toUri
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.jni.ArrayBuffer
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import java.util.zip.CRC32
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

class CatimaBackupModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CatimaBackup")
    // 読み込んだ写真をJavaのヒープに複製せず、渡された範囲だけ照合する。
    Function("photoDigest") { bytes: ArrayBuffer ->
      bytes.withJSBytes { buffer ->
        val digest = MessageDigest.getInstance("SHA-256")
        digest.update(buffer)
        digest.digest()
      }
    }
    Function("crc32") { bytes: ArrayBuffer ->
      bytes.withJSBytes { buffer ->
        val crc = CRC32()
        if (Build.VERSION.SDK_INT >= 26) crc.update(buffer) else crc.updateInChunks(buffer)
        crc.value.toDouble()
      }
    }
    AsyncFunction("protectAsync") Coroutine { bytes: ByteArray ->
      transfer(encrypt = true) { password -> protect(bytes, password, appContext.cacheDirectory) }
    }
    AsyncFunction("unprotectAsync") Coroutine { url: String ->
      transfer(encrypt = false) { password ->
        val uri = url.toUri()
        require(uri.scheme == "file")
        val copy = File(requireNotNull(uri.path)).canonicalFile
        require(copy.parentFile == File(appContext.cacheDirectory, "DocumentPicker").canonicalFile)
        unprotect(copy, password)
      }
    }
    AsyncFunction("samePhotoAsync") Coroutine { first: ByteArray, second: ByteArray ->
      withContext(Dispatchers.Default) { samePhoto(first, second) }
    }
  }

  private suspend fun transfer(encrypt: Boolean, action: (CharArray) -> ByteArray): ByteArray? {
    val password = withContext(Dispatchers.Main) {
      prompt(requireNotNull(appContext.currentActivity), encrypt)
    } ?: return null
    try {
      return withContext(Dispatchers.IO) { action(password) }
    } finally {
      password.fill('\u0000')
    }
  }
}

// Catimaで再保存すると、同じ画素でもPNGの色形式や圧縮が変わる。
// 大きな写真は2枚同時に展開せず、別々に残す。
private fun samePhoto(first: ByteArray, second: ByteArray): Boolean {
  fun bounds(bytes: ByteArray) = BitmapFactory.Options().apply {
    inJustDecodeBounds = true
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, this)
  }
  val a = bounds(first)
  val b = bounds(second)
  if (a.outWidth != b.outWidth || a.outHeight != b.outHeight ||
      a.outWidth <= 0 || a.outHeight <= 0 || a.outWidth.toLong() * a.outHeight > 4_194_304L) {
    return false
  }
  val left = BitmapFactory.decodeByteArray(first, 0, first.size) ?: return false
  try {
    val right = BitmapFactory.decodeByteArray(second, 0, second.size) ?: return false
    try {
      return left.sameAs(right)
    } finally {
      right.recycle()
    }
  } finally {
    left.recycle()
  }
}

private fun input(activity: Activity, title: String) = EditText(activity).apply {
  hint = title
  setSingleLine(true)
  isSaveEnabled = false
  if (Build.VERSION.SDK_INT >= 26) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
  inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
}

// パスワードはダイアログからZip4jに直接渡し、JSや画面の復元データに残さない。
private suspend fun prompt(activity: Activity, encrypt: Boolean): CharArray? =
  suspendCancellableCoroutine { result ->
    val first = input(activity, "パスワード")
    val second = if (encrypt) input(activity, "もう一度入力") else null
    val fields = LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      val margin = (20 * resources.displayMetrics.density).toInt()
      setPadding(margin, 0, margin, 0)
      addView(first)
      second?.let { addView(it) }
    }
    val dialog = AlertDialog.Builder(activity)
      .setTitle(if (encrypt) "ZIPのパスワードを設定" else "ZIPのパスワードを入力")
      .setView(fields)
      .setNegativeButton("キャンセル", null)
      .setPositiveButton(if (encrypt) "設定" else "開く", null)
      .create()
    dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    dialog.setOnDismissListener {
      first.text.clear()
      second?.text?.clear()
      if (result.isActive) result.resume(null)
    }
    result.invokeOnCancellation { activity.runOnUiThread { dialog.dismiss() } }
    if (!result.isActive) return@suspendCancellableCoroutine
    dialog.show()
    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
      if (first.text.isEmpty()) {
        first.error = "パスワードを入力してください"
      } else if (second != null && !TextUtils.equals(first.text, second.text)) {
        second.error = "パスワードが一致しません"
      } else {
        val password = CharArray(first.length())
        TextUtils.getChars(first.text, 0, first.length(), password, 0)
        if (result.isActive) result.resume(password)
        dialog.dismiss()
      }
    }
  }
