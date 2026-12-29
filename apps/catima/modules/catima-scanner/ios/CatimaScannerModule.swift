// SPDX-License-Identifier: GPL-3.0-or-later
import ExpoModulesCore

public final class CatimaScannerModule: Module {
    public func definition() -> ModuleDefinition {
        Name("CatimaScanner")

        AsyncFunction("scanImageAsync") { (uri: String) throws -> [[String: String]] in
            try CardCodeReader.image(uri)
        }

        AsyncFunction("scanPdfAsync") { (uri: String) throws -> [[String: String]] in
            try CardCodeReader.pdf(uri)
        }
    }
}
