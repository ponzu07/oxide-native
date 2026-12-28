// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import java.io.File
import java.io.IOException
import java.io.InputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SharedFileTest {
  @get:Rule val temp = TemporaryFolder()

  @Test
  fun copiesToPrivateNameUpToLimit() {
    val bytes = ByteArray(70000) { (it % 200).toByte() }
    val dir = File(temp.root, "DocumentPicker")
    val file = copySharedFile(bytes.inputStream(), dir, bytes.size)
    assertEquals(dir, file.parentFile)
    assertArrayEquals(bytes, file.readBytes())
  }

  @Test
  fun removesEmptyOversizedAndIncompleteCopies() {
    val dir = temp.newFolder()
    for (length in listOf(0, 65537)) {
      assertThrows(IllegalArgumentException::class.java) {
        copySharedFile(ByteArray(length).inputStream(), dir, 65536)
      }
    }
    val broken = object : InputStream() {
      override fun read(): Int = throw IOException()
    }
    assertThrows(IOException::class.java) { copySharedFile(broken, dir, 65536) }
    assertEquals(0, dir.listFiles()!!.size)
  }
}
