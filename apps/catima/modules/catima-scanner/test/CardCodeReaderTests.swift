// SPDX-License-Identifier: GPL-3.0-or-later
import UIKit
import XCTest

final class CardCodeReaderTests: XCTestCase {
    private func sample(_ name: String, _ ext: String) throws -> String {
        let bundle = Bundle(for: CardCodeReaderTests.self)
        return try XCTUnwrap(bundle.url(forResource: name, withExtension: ext)).absoluteString
    }

    func testCodesFromCardImages() throws {
        let code = try CardCodeReader.image(sample("code", "png"))
        XCTAssertEqual(code, [["type": "CODE_128", "data": "BK-000159"]])
        let qr = try CardCodeReader.image(sample("qr", "png"))
        XCTAssertEqual(qr, [["type": "QR_CODE", "data": "000314159"]])
    }

    func testFirstPageOfEachCode() throws {
        let codes = try CardCodeReader.pdf(sample("demo", "pdf"))
        XCTAssertEqual(codes, [
            ["type": "QR_CODE", "data": "DEMO-001", "page": "1"],
            ["type": "QR_CODE", "data": "DEMO-002", "page": "2"],
        ])
    }

    func testRejectsInvalidFiles() throws {
        XCTAssertThrowsError(try CardCodeReader.image("https://example.invalid/card.png"))
        let png = try sample("code", "png")
        XCTAssertThrowsError(try CardCodeReader.pdf(png))
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".pdf")
        defer { try? FileManager.default.removeItem(at: url) }
        let pdf = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 100, height: 100))
        try pdf.writePDF(to: url) { context in
            for _ in 1...21 { context.beginPage() }
        }
        XCTAssertThrowsError(try CardCodeReader.pdf(url.absoluteString))
    }
}
