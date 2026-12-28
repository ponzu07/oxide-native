// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatWriter
import com.google.zxing.common.BitMatrix
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import org.junit.Assert.assertEquals
import org.junit.Test

class DecodeTest {
  private fun qr(value: String) =
    MultiFormatWriter().encode(value, BarcodeFormat.QR_CODE, 264, 264)

  private fun BitMatrix.place(code: BitMatrix, left: Int, top: Int) {
    for (y in 0 until code.height) {
      for (x in 0 until code.width) {
        if (code[x, y]) set(x + left, y + top)
      }
    }
  }

  private fun read(matrix: BitMatrix): List<Code> {
    val pixels = IntArray(matrix.width * matrix.height) { index ->
      if (matrix[index % matrix.width, index / matrix.width]) 0xff000000.toInt() else -1
    }
    return decodeImage(matrix.width, matrix.height, pixels)
  }

  @Test
  fun blankImage() {
    assertEquals(emptyList<Code>(), read(BitMatrix(220, 320)))
  }

  @Test
  fun codabarKeepsGuards() {
    val code = MultiFormatWriter().encode("B001234D", BarcodeFormat.CODABAR, 600, 180)
    assertEquals(listOf(mapOf("type" to "CODABAR", "data" to "B001234D")), read(code))
  }

  @Test
  fun shortItf() {
    for (value in listOf("00", "12", "0012", "012345", "1234567890123456")) {
      val code = MultiFormatWriter().encode(value, BarcodeFormat.ITF, 680, 180)
      assertEquals(listOf(mapOf("type" to "ITF", "data" to value)), read(code))
    }
  }

  private fun numberedQr(mask: Int, level: ErrorCorrectionLevel) = MultiFormatWriter().encode(
    "000314159", BarcodeFormat.QR_CODE, 696, 696,
    mapOf(EncodeHintType.QR_MASK_PATTERN to mask, EncodeHintType.ERROR_CORRECTION to level)
  )

  @Test
  fun qrEdgesAreNotShortBars() {
    val expected = listOf(mapOf("type" to "QR_CODE", "data" to "000314159"))
    for (level in ErrorCorrectionLevel.values()) {
      for (mask in 0..7) {
        val code = numberedQr(mask, level)
        repeat(4) { turns ->
          assertEquals("QR $level/$mask, turn $turns", expected, read(code))
          code.rotate90()
        }
      }
    }
  }

  @Test
  fun shortItfNextToQrRemainsSelectable() {
    // 91はこのQRの端をITFと誤認した場合と同じ値。
    for (number in listOf("02", "91")) {
      val page = BitMatrix(720, 960)
      page.place(numberedQr(2, ErrorCorrectionLevel.L), 12, 0)
      val code = MultiFormatWriter().encode(number, BarcodeFormat.ITF, 600, 180)
      page.place(code, 60, 736)
      val expected = setOf(
        mapOf("type" to "QR_CODE", "data" to "000314159"),
        mapOf("type" to "ITF", "data" to number)
      )
      assertEquals(expected, read(page).toSet())
      page.rotate90()
      assertEquals(expected, read(page).toSet())
    }
  }

  @Test
  fun invertedQr() {
    val code = qr("BOOK-0001")
    code.flip()
    val expected = mapOf("type" to "QR_CODE", "data" to "BOOK-0001")
    assertEquals(listOf(expected), read(code))
  }

  @Test
  fun verticalCode128() {
    val code = MultiFormatWriter().encode("000735", BarcodeFormat.CODE_128, 480, 150)
    code.rotate90()
    val expected = mapOf("type" to "CODE_128", "data" to "000735")
    assertEquals(listOf(expected), read(code))
  }

  @Test
  fun twoCodesOnOnePage() {
    val page = BitMatrix(328, 700)
    for ((index, value) in listOf("FIRST", "SECOND").withIndex()) {
      page.place(qr(value), 32, 24 + index * 368)
    }
    assertEquals(listOf("FIRST", "SECOND"), read(page).map { it.getValue("data") }.sorted())
  }

  @Test
  fun sameNumberInTwoFormats() {
    val page = BitMatrix(400, 900)
    page.place(qr("000735"), 68, 32)
    val code = MultiFormatWriter().encode("000735", BarcodeFormat.CODE_128, 480, 150)
    code.rotate90()
    page.place(code, 125, 360)
    val items = read(page)
    assertEquals(listOf("CODE_128", "QR_CODE"), items.map { it.getValue("type") }.sorted())
    assertEquals(setOf("000735"), items.map { it.getValue("data") }.toSet())
  }

  @Test
  fun qrAndVerticalBarsOnOnePage() {
    val page = BitMatrix(400, 900)
    page.place(qr("COUPON"), 68, 32)
    val code = MultiFormatWriter().encode("000735", BarcodeFormat.CODE_128, 480, 150)
    code.rotate90()
    page.place(code, 125, 360)
    assertEquals(listOf("000735", "COUPON"), read(page).map { it.getValue("data") }.sorted())
  }
}
