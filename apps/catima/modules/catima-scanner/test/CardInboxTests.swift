// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation
import XCTest
#if canImport(UniformTypeIdentifiers)
import UniformTypeIdentifiers
#endif

final class CardInboxTests: XCTestCase {
    private let files = FileManager.default
    private let bundle = "dev.oxidenative.catima"

    private func temporaryInbox() throws -> CardInbox {
        let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let inbox = CardInbox(documents: root.appendingPathComponent("Documents"),
                              temporary: root.appendingPathComponent("tmp"),
                              cache: root.appendingPathComponent("Caches"),
                              bundle: bundle)
        try files.createDirectory(at: inbox.documents.appendingPathComponent("Inbox"), withIntermediateDirectories: true)
        try files.createDirectory(at: inbox.temporary.appendingPathComponent(bundle + "-Inbox"), withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: root) }
        return inbox
    }

    func testIncomingCopies() throws {
        let inbox = try temporaryInbox()
        let folders = [inbox.documents.appendingPathComponent("Inbox"),
                       inbox.temporary.appendingPathComponent(bundle + "-Inbox")]
        let types = ["ZIP": "import", "csv": "import", "json": "import", "PNG": "image",
                     "jpeg": "image", "jpg": "image", "pdf": "pdf"]
        let bytes = Data("000314159".utf8)
        for folder in folders {
            for (ext, kind) in types {
                let source = folder.appendingPathComponent("会員証 1.\(ext)")
                try bytes.write(to: source)
                let copy = try XCTUnwrap(inbox.take(source.absoluteString))
                XCTAssertEqual(copy["kind"], kind)
                let file = try XCTUnwrap(URL(string: XCTUnwrap(copy["uri"])))
                XCTAssertEqual(file.deletingLastPathComponent().path, inbox.cache.appendingPathComponent("DocumentPicker").path)
                XCTAssertFalse(file.lastPathComponent.contains("会員証"))
                XCTAssertEqual(try Data(contentsOf: file), bytes)
                XCTAssertNil(try inbox.take(source.absoluteString))
            }
        }
    }

    func testOriginalIsUntouched() throws {
        let inbox = try temporaryInbox()
        let source = inbox.documents.appendingPathComponent("元の会員証.csv")
        let bytes = Data("000314159".utf8)
        try bytes.write(to: source)
        let link = inbox.documents.appendingPathComponent("Inbox/link.csv")
        try files.createSymbolicLink(at: link, withDestinationURL: source)
        XCTAssertNil(try inbox.take(link.absoluteString))
        XCTAssertNil(try inbox.take(source.absoluteString))
        XCTAssertNil(try inbox.take("https://example.invalid/backup.zip"))
        XCTAssertEqual(try Data(contentsOf: source), bytes)
    }

    #if canImport(UniformTypeIdentifiers)
    func testDeclaredTypes() {
        XCTAssertEqual([UTType.commaSeparatedText, .zip, .json, .png, .jpeg, .pdf].map(\.identifier),
                       ["public.comma-separated-values-text", "public.zip-archive", "public.json",
                        "public.png", "public.jpeg", "com.adobe.pdf"])
    }
    #endif
}
