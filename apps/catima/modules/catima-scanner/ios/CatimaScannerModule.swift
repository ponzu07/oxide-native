// SPDX-License-Identifier: GPL-3.0-or-later
import ExpoModulesCore
import Foundation

public final class CatimaScannerModule: Module {
    public func definition() -> ModuleDefinition {
        Name("CatimaScanner")

        AsyncFunction("takeDocumentAsync") { (uri: String) throws -> [String: String]? in
            try CardInbox.current().take(uri)
        }

        AsyncFunction("samePhotoAsync") { (first: Data, second: Data) -> Bool in
            CardPhoto.same(first, second)
        }

        AsyncFunction("scanImageAsync") { (uri: String) throws -> [[String: String]] in
            try CardCodeReader.image(uri)
        }

        AsyncFunction("scanPdfAsync") { (uri: String) throws -> [[String: String]] in
            try CardCodeReader.pdf(uri)
        }
    }
}
