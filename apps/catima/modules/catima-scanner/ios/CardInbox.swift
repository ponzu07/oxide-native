// SPDX-License-Identifier: GPL-3.0-or-later
import Foundation

struct CardInbox {
    let documents: URL
    let temporary: URL
    let cache: URL
    let bundle: String

    static func current() throws -> Self {
        let files = FileManager.default
        guard let bundle = Bundle.main.bundleIdentifier else { throw CocoaError(.fileReadUnknown) }
        return Self(
            documents: try files.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: false),
            temporary: files.temporaryDirectory,
            cache: try files.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true),
            bundle: bundle
        )
    }

    // iOSがアプリに渡したコピーだけを扱う。書類の原本やアプリ内の別のファイルには触れない。
    func take(_ uri: String) throws -> [String: String]? {
        guard let url = URL(string: uri), url.isFileURL,
              (url.host ?? "").isEmpty, url.query == nil, url.fragment == nil else { return nil }
        let folder = url.deletingLastPathComponent().resolvingSymlinksInPath().path
        let inbox = documents.resolvingSymlinksInPath().appendingPathComponent("Inbox")
        let transient = temporary.resolvingSymlinksInPath().appendingPathComponent(bundle + "-Inbox")
        guard folder == inbox.path || folder == transient.path else { return nil }

        let kind: String
        let ext = url.pathExtension.lowercased()
        switch ext {
        case "csv", "zip", "json": kind = "import"
        case "png", "jpg", "jpeg": kind = "image"
        case "pdf": kind = "pdf"
        default: throw CocoaError(.fileReadUnsupportedScheme)
        }

        let files = FileManager.default
        // 起動時と起動後の両方に同じURLが届いても、取り込むのは1度だけ。
        guard files.fileExists(atPath: url.path) else { return nil }
        let attributes = try files.attributesOfItem(atPath: url.path)
        guard attributes[.type] as? FileAttributeType == .typeRegular else { return nil }
        let dir = cache.appendingPathComponent("DocumentPicker", isDirectory: true)
        try files.createDirectory(at: dir, withIntermediateDirectories: true)
        let copy = dir.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
        try files.moveItem(at: url, to: copy)
        return ["kind": kind, "uri": copy.absoluteString]
    }
}
