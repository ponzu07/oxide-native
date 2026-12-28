// SPDX-License-Identifier: GPL-3.0-or-later
package expo.modules.catimascanner

import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.Reader
import com.google.zxing.Result
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.multi.GenericMultipleBarcodeReader

internal typealias Code = Map<String, String>

// ZXingの既定では6桁未満のITFとCodabarの開始・終了記号が失われる。
internal val itfLengths = intArrayOf(2, 4, 6, 8, 10, 12, 14)

internal val formats = listOf(
  BarcodeFormat.AZTEC, BarcodeFormat.CODABAR, BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93, BarcodeFormat.CODE_128, BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.EAN_8, BarcodeFormat.EAN_13, BarcodeFormat.ITF,
  BarcodeFormat.PDF_417, BarcodeFormat.QR_CODE, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E
)

internal fun decodeImage(width: Int, height: Int, pixels: IntArray): List<Code> {
  val source = RGBLuminanceSource(width, height, pixels)
  val first = decode(source)
  if (first.isEmpty()) return decode(rotate(source))
  // 短いITFだけが見つかった場合も、向きを変えるとQR全体を認識できることがある。
  if (first.all { it["type"] == "ITF" && it.getValue("data").length < 6 }) {
    val other = decode(rotate(source))
    if (other.any { it["type"] == "QR_CODE" }) return other
  }
  return first
}

// カメラの向きが画像のメタデータだけに保存されている場合は縦のバーも探す。
private fun rotate(source: LuminanceSource): LuminanceSource {
  val w = source.width
  val h = source.height
  val input = source.matrix
  val output = ByteArray(w * h)
  for (y in 0 until h) {
    for (x in 0 until w) output[x * h + h - 1 - y] = input[y * w + x]
  }
  return PlanarYUVLuminanceSource(output, h, w, 0, 0, h, w, false)
}

// ZXingは文字列だけで重複を除いてから座標を元画像に戻す。
// 一時的に検出番号を渡し、同じ値の別形式や別の位置も判定してから重複を除く。
private class CodeReader(private val delegate: Reader = MultiFormatReader()) : Reader by delegate {
  private val values = mutableListOf<String>()

  override fun decode(image: BinaryBitmap, hints: Map<DecodeHintType, *>?): Result {
    val result = delegate.decode(image, hints)
    val index = values.size
    values.add(result.text)
    return Result(index.toString(), null, result.resultPoints, result.barcodeFormat)
  }

  fun codes(results: Array<Result>): List<Code> {
    val qrCodes = results.filter { it.barcodeFormat == BarcodeFormat.QR_CODE }
    val codes = linkedSetOf<Code>()
    for (result in results) {
      val value = values[result.text.toInt()]
      // 切り分けたQRの端が短いITFの縞模様に見えることがある。
      if (result.barcodeFormat == BarcodeFormat.ITF && value.length < 6 &&
        qrCodes.any { insideQr(result, it) }
      ) continue
      codes.add(mapOf("type" to result.barcodeFormat.name, "data" to value))
    }
    return codes.toList()
  }
}

private fun insideQr(bars: Result, qr: Result): Boolean {
  val points = qr.resultPoints ?: return false
  val ends = bars.resultPoints ?: return false
  if (points.size < 3 || ends.size < 2) return false
  // 左上の位置検出パターンを原点にして、バーの中点をQRの向きで判定する。
  val (bottom, origin, right) = points
  val dx = (ends[0].x + ends[1].x) / 2 - origin.x
  val dy = (ends[0].y + ends[1].y) / 2 - origin.y
  val ux = right.x - origin.x
  val uy = right.y - origin.y
  val vx = bottom.x - origin.x
  val vy = bottom.y - origin.y
  val area = ux * vy - uy * vx
  if (area == 0f) return false
  // 最小のQRでも中心間は14マス、中心から外周は3.5マス。
  val span = -0.25f..1.25f
  return (dx * vy - dy * vx) / area in span && (ux * dy - uy * dx) / area in span
}

private fun decode(source: LuminanceSource): List<Code> {
  val hints = mapOf(
    DecodeHintType.POSSIBLE_FORMATS to formats,
    DecodeHintType.RETURN_CODABAR_START_END to true,
    DecodeHintType.ALLOWED_LENGTHS to itfLengths,
    DecodeHintType.TRY_HARDER to true,
    DecodeHintType.ALSO_INVERTED to true
  )
  val reader = CodeReader()
  return try {
    val results = GenericMultipleBarcodeReader(reader).decodeMultiple(BinaryBitmap(HybridBinarizer(source)), hints)
    reader.codes(results)
  } catch (_: NotFoundException) {
    emptyList()
  }
}
