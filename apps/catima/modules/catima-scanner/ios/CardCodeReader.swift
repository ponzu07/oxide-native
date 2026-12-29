// SPDX-License-Identifier: GPL-3.0-or-later
import CoreGraphics
import Foundation
import ImageIO
import Vision

struct CardCodeReader {
    enum ReadError: Error {
        case invalidFile, invalidPDF, invalidImage
    }

    private static let maxEdge = 2304
    private static let formats: [VNBarcodeSymbology: String] = [
        .aztec: "AZTEC", .codabar: "CODABAR", .code39: "CODE_39",
        .code93: "CODE_93", .code128: "CODE_128", .dataMatrix: "DATA_MATRIX",
        .ean8: "EAN_8", .ean13: "EAN_13", .i2of5: "ITF", .itf14: "ITF",
        .pdf417: "PDF_417", .qr: "QR_CODE", .upce: "UPC_E",
    ]

    private struct Code: Hashable {
        let type: String
        let data: String
    }

    private var seen: Set<Code> = []
    private var results: [[String: String]] = []

    private static func localFile(_ uri: String) throws -> URL {
        guard let url = URL(string: uri), url.isFileURL else { throw ReadError.invalidFile }
        let info = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard info.isRegularFile == true, let size = info.fileSize,
              size > 0, size <= 32 * 1024 * 1024 else { throw ReadError.invalidFile }
        return url
    }

    static func image(_ uri: String) throws -> [[String: String]] {
        let url = try localFile(uri)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxEdge,
        ]
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { throw ReadError.invalidImage }
        var reader = CardCodeReader()
        try reader.scan(image)
        return reader.results
    }

    static func pdf(_ uri: String) throws -> [[String: String]] {
        let url = try localFile(uri)
        guard let document = CGPDFDocument(url as CFURL), !document.isEncrypted,
              (1...20).contains(document.numberOfPages) else { throw ReadError.invalidPDF }
        var reader = CardCodeReader()
        for index in 1...document.numberOfPages {
            // ページごとに画像と読み取り用のメモリを解放する。
            try autoreleasepool {
                guard let page = document.page(at: index) else { throw ReadError.invalidPDF }
                try reader.scan(render(page), page: index)
            }
            if reader.results.count > 32 { break }
        }
        return reader.results
    }

    private static func render(_ page: CGPDFPage) throws -> CGImage {
        let box = page.getBoxRect(.cropBox)
        guard !box.isEmpty, !box.isInfinite, box.width.isFinite, box.height.isFinite
        else { throw ReadError.invalidPDF }
        let rotated = page.rotationAngle % 180 != 0
        let edge = max(box.width, box.height)
        let width = max(1, Int((rotated ? box.height : box.width) / edge * CGFloat(maxEdge)))
        let height = max(1, Int((rotated ? box.width : box.height) / edge * CGFloat(maxEdge)))
        let rect = CGRect(x: 0, y: 0, width: width, height: height)
        guard let context = CGContext(
            data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { throw ReadError.invalidPDF }
        context.setFillColor(gray: 1, alpha: 1)
        context.fill(rect)
        context.concatenate(page.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: true))
        context.drawPDFPage(page)
        guard let image = context.makeImage() else { throw ReadError.invalidPDF }
        return image
    }

    private mutating func scan(_ image: CGImage, page: Int? = nil) throws {
        let request = VNDetectBarcodesRequest()
        request.symbologies = try request.supportedSymbologies().filter { Self.formats[$0] != nil }
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        for result in request.results ?? [] {
            guard let type = Self.formats[result.symbology],
                  let data = result.payloadStringValue, !data.isEmpty,
                  seen.insert(Code(type: type, data: data)).inserted else { continue }
            var code = ["type": type, "data": data]
            if let page { code["page"] = String(page) }
            results.append(code)
            // 33件目で共通の上限メッセージを表示する。
            if results.count > 32 { break }
        }
    }
}
