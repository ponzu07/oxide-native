// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimabackup

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import net.lingala.zip4j.io.inputstream.ZipInputStream as CatimaInput
import net.lingala.zip4j.model.enums.EncryptionMethod
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class BackupTest {
  @get:Rule val directory = TemporaryFolder()
  private val password = "見本-only-for-tests".toCharArray()
  private val parts = linkedMapOf(
    "catima.csv" to "2\r\n\r\n_id\r\nサンプル\r\n".toByteArray(),
    "card_8_back.png" to ByteArray(60000) { (it % 193).toByte() }
  )

  private fun zip(files: Map<String, ByteArray>): ByteArray {
    val buffer = ByteArrayOutputStream()
    ZipOutputStream(buffer).use { zip ->
      files.forEach { (name, data) ->
        zip.putNextEntry(ZipEntry(name))
        zip.write(data)
        zip.closeEntry()
      }
    }
    return buffer.toByteArray()
  }

  @Test
  fun android7ChecksOnlyTheSelectedBytes() {
    for (length in listOf(0, 1, DEFAULT_BUFFER_SIZE, DEFAULT_BUFFER_SIZE * 2 + 7)) {
      val data = ByteArray(length + 9) { (it * 13).toByte() }
      val source = ByteBuffer.allocateDirect(data.size).put(data).asReadOnlyBuffer()
      source.position(3)
      source.limit(3 + length)
      val expected = CRC32().apply { update(data, 3, length) }.value
      assertEquals(expected, CRC32().apply { updateInChunks(source) }.value)
      assertEquals(0, source.remaining())
    }
  }

  @Test
  fun normalReaderCanOpenExportWithPassword() {
    val output = protect(zip(parts), password, directory.root)
    assertTrue(directory.root.list().orEmpty().isEmpty())
    CatimaInput(ByteArrayInputStream(output), password).use { zip ->
      for ((name, data) in parts) {
        val header = zip.nextEntry
        assertEquals(name, header.fileName)
        assertEquals(EncryptionMethod.AES, header.encryptionMethod)
        assertArrayEquals(data, zip.readBytes())
      }
      assertNull(zip.nextEntry)
    }
    val archive = directory.newFile("backup.zip").apply { writeBytes(output) }
    val clear = unprotect(archive, password)
    assertArrayEquals(output, archive.readBytes())
    assertEquals(listOf("backup.zip"), directory.root.list().orEmpty().toList())
    ZipInputStream(ByteArrayInputStream(clear)).use { zip ->
      for ((name, data) in parts) {
        assertEquals(name, zip.nextEntry.name)
        assertArrayEquals(data, zip.readBytes())
      }
      assertNull(zip.nextEntry)
    }
  }

  @Test
  fun rejectsEmptyPasswordAndOtherFiles() {
    val cache = directory.root
    assertThrows(IllegalArgumentException::class.java) { protect(zip(parts), charArrayOf(), cache) }
    assertThrows(IllegalArgumentException::class.java) {
      protect(zip(mapOf("other.csv" to byteArrayOf(1))), password, cache)
    }
    assertThrows(IllegalArgumentException::class.java) { protect(zip(parts - "catima.csv"), password, cache) }
    assertTrue(cache.list().orEmpty().isEmpty())
    val plain = directory.newFile().apply { writeBytes(zip(parts)) }
    assertThrows(IllegalArgumentException::class.java) { unprotect(plain, password) }
  }

  @Test
  fun oversizeCsvLeavesNoTemporaryFile() {
    val large = zip(mapOf("catima.csv" to ByteArray(4 * 1024 * 1024 + 1)))
    assertThrows(IllegalArgumentException::class.java) { protect(large, password, directory.root) }
    assertTrue(directory.root.list().orEmpty().isEmpty())
  }
}
