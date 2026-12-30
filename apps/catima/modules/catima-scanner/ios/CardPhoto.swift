// SPDX-License-Identifier: GPL-3.0-or-later
import CoreGraphics
import Foundation
import ImageIO

struct CardPhoto {
    private let source: CGImageSource
    private let width: Int
    private let height: Int

    private init?(_ data: Data) {
        guard data.count <= 12 * 1024 * 1024,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetType(source) as String? == "public.png",
              CGImageSourceGetCount(source) == 1,
              let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              (info[kCGImagePropertyOrientation] as? Int ?? 1) == 1,
              let width = info[kCGImagePropertyPixelWidth] as? Int,
              let height = info[kCGImagePropertyPixelHeight] as? Int,
              (1...8192).contains(width), (1...8192).contains(height),
              width * height <= 4_194_304 else { return nil }
        self.source = source
        self.width = width
        self.height = height
    }

    private func pixels() -> Data? {
        let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
        guard let image = CGImageSourceCreateImageAtIndex(source, 0, options),
              CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete,
              image.bitsPerComponent == 8, image.width == width, image.height == height,
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var buffer = Data(count: width * height * 4)
        let complete = buffer.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) -> Bool in
            let format = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height,
                                          bitsPerComponent: 8, bytesPerRow: width * 4,
                                          space: space, bitmapInfo: format) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            // 半透明の色は乗算で丸められるため、異なる写真をまとめない。
            return stride(from: 3, to: bytes.count, by: 4).allSatisfy { bytes[$0] == 255 }
        }
        return complete ? buffer : nil
    }

    static func same(_ first: Data, _ second: Data) -> Bool {
        guard let left = CardPhoto(first), let right = CardPhoto(second),
              left.width == right.width, left.height == right.height,
              let a = autoreleasepool(invoking: left.pixels),
              let b = autoreleasepool(invoking: right.pixels) else { return false }
        return a == b
    }
}
