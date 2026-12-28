// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimabackup

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FilterOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.util.zip.CRC32
import net.lingala.zip4j.io.inputstream.ZipInputStream
import net.lingala.zip4j.io.outputstream.ZipOutputStream
import net.lingala.zip4j.model.ZipParameters
import net.lingala.zip4j.model.enums.EncryptionMethod

private const val MB = 1024 * 1024
private const val MAX_BYTES = 64 * MB
private val image = Regex("""card_[1-9]\d*_(front|back|icon)\.png""")

// Android 7ではCRC32にByteBufferを直接渡せない。写真全体のコピーは避ける。
internal fun CRC32.updateInChunks(source: ByteBuffer) {
  val chunk = ByteArray(minOf(source.remaining(), DEFAULT_BUFFER_SIZE))
  while (source.hasRemaining()) {
    val size = minOf(chunk.size, source.remaining())
    source.get(chunk, 0, size)
    update(chunk, 0, size)
  }
}

// 暗号化した側だけをファイルに置く。入出力とコピーの3つを同時に確保しない。
internal fun protect(bytes: ByteArray, password: CharArray, cache: File): ByteArray {
  require(bytes.size in 1..MAX_BYTES)
  val encrypted = File.createTempFile("catima-protected-", ".zip", cache)
  try {
    encrypted.outputStream().buffered().use {
      convert(bytes.inputStream(), it, password, encrypt = true)
    }
    return encrypted.readBytes()
  } finally {
    encrypted.delete()
  }
}

internal fun unprotect(file: File, password: CharArray): ByteArray {
  require(file.length() in 1L..MAX_BYTES.toLong())
  val clear = ByteArrayOutputStream()
  file.inputStream().buffered().use { convert(it, clear, password, encrypt = false) }
  return clear.toByteArray()
}

// 圧縮後の上限も書き込み前に確認し、最後のヘッダーでバッファが倍増するのを防ぐ。
private class LimitedZip(target: OutputStream) : FilterOutputStream(target) {
  private var remaining = MAX_BYTES

  override fun write(value: Int) {
    require(remaining > 0)
    remaining--
    out.write(value)
  }

  override fun write(data: ByteArray, offset: Int, length: Int) {
    require(length in 0..remaining)
    remaining -= length
    out.write(data, offset, length)
  }
}

// Catimaと同じZip4jで各項目を処理する。復元したファイルを端末上に展開しない。
private fun convert(from: InputStream, target: OutputStream, password: CharArray, encrypt: Boolean) {
  require(password.isNotEmpty())
  val to = LimitedZip(target)
  val names = mutableSetOf<String>()
  val buffer = ByteArray(32 * 1024)
  var total = 0
  val source = if (encrypt) ZipInputStream(from) else ZipInputStream(from, password)
  source.use { input ->
    val sink = if (encrypt) ZipOutputStream(to, password) else ZipOutputStream(to)
    sink.use { output ->
      while (true) {
        val header = input.nextEntry ?: break
        val name = header.fileName
        require(header.isEncrypted != encrypt)
        require(names.size < 10000 && names.add(name))
        val limit = when {
          name == "catima.csv" -> 4 * MB
          image.matches(name) -> 12 * MB
          else -> throw IllegalArgumentException()
        }
        val parameters = ZipParameters().apply {
          fileNameInZip = name
          if (encrypt) {
            isEncryptFiles = true
            encryptionMethod = EncryptionMethod.AES
          }
        }
        output.putNextEntry(parameters)
        var size = 0
        while (true) {
          val n = input.read(buffer)
          if (n < 0) break
          size += n
          total += n
          require(size <= limit && total <= MAX_BYTES)
          output.write(buffer, 0, n)
        }
        require(size > 0)
        output.closeEntry()
      }
      require("catima.csv" in names)
    }
  }
}
