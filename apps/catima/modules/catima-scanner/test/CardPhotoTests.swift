// SPDX-License-Identifier: GPL-3.0-or-later
import UIKit
import XCTest

final class CardPhotoTests: XCTestCase {
    private func sample(_ name: String) throws -> Data {
        let bundle = Bundle(for: CardPhotoTests.self)
        return try Data(contentsOf: XCTUnwrap(bundle.url(forResource: name, withExtension: "bin")))
    }

    func testRecompressedPhoto() throws {
        let original = try sample("original")
        let compressed = try sample("compressed")
        let changed = try sample("changed")
        XCTAssertNotEqual(original, compressed)
        XCTAssertTrue(CardPhoto.same(original, compressed))
        XCTAssertFalse(CardPhoto.same(original, changed))
        XCTAssertFalse(CardPhoto.same(compressed, changed))
    }

    func testUncertainPhotosStaySeparate() throws {
        let valid = try sample("original")
        XCTAssertFalse(CardPhoto.same(valid, Data()))
        XCTAssertFalse(CardPhoto.same(valid, valid.prefix(40)))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        for size in [CGSize(width: 16, height: 12), CGSize(width: 2048, height: 2049)] {
            let image = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
                UIColor.white.setFill()
                context.fill(CGRect(origin: .zero, size: size))
                if size.width == 16 { context.cgContext.clear(CGRect(x: 0, y: 0, width: 1, height: 1)) }
            }
            XCTAssertFalse(CardPhoto.same(image, image))
        }
    }
}
