// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import java.io.File
import java.io.InputStream

// 送信元のファイル名や申告サイズを使わず、実際に読んだ長さで制限する。
internal fun copySharedFile(input: InputStream, directory: File, limit: Int): File {
  require(directory.isDirectory || directory.mkdirs())
  val file = File.createTempFile("shared-", ".tmp", directory)
  try {
    file.outputStream().use { output ->
      val buffer = ByteArray(32 * 1024)
      var size = 0
      while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        require(n in 1..(limit - size))
        output.write(buffer, 0, n)
        size += n
      }
      require(size > 0)
    }
    return file
  } catch (e: Exception) {
    file.delete()
    throw e
  }
}
