import UIKit
import XCTest

final class SmokeTests: XCTestCase {
    @MainActor
    func testExample() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        let bundle = try XCTUnwrap(env["OXIDE_BUNDLE_ID"])
        let app = XCUIApplication(bundleIdentifier: bundle)
        let expoGo = bundle == "host.exp.Exponent"
        func launch() throws {
            if expoGo {
                // ホーム画面を経由せず、テスト対象のMetroに接続する。
                let url = "exp://127.0.0.1:8081?__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1"
                app.open(try XCTUnwrap(URL(string: url)))
            } else {
                app.launch()
            }
        }

        @discardableResult
        func find(_ label: String, timeout: TimeInterval = 15) -> XCUIElement {
            let query = NSPredicate(format: "label == %@", label)
            let element = app.descendants(matching: .any).matching(query).firstMatch
            XCTAssertTrue(element.waitForExistence(timeout: timeout), "Missing \(label)\n\(app.debugDescription)")
            return element
        }

        var screenshotIndex = 0
        func attachScreenshot() {
            guard env["OXIDE_IOS_SCREENSHOTS"] != "0" else { return }
            screenshotIndex += 1
            let png = XCUIScreen.main.screenshot().pngRepresentation
            let screenshot = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            screenshot.name = "oxide-\(screenshotIndex)"
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }

        try launch()
        let mode = expoGo ? "expo" : "release"
        find("Empty", timeout: 120)
        let save = find("Save note")
        let cutoff = Date().addingTimeInterval(25)
        while !save.isHittable && Date() < cutoff { Thread.sleep(forTimeInterval: 0.2) }
        XCTAssertTrue(save.isHittable, app.debugDescription)
        attachScreenshot()
        save.tap()
        find("Saving paused")
        find("Note 000314159")
        attachScreenshot()
        print("RETRY_PAUSED", mode)
        let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
        settings.launch()
        XCTAssertTrue(settings.wait(for: .runningForeground, timeout: 40))
        XCTAssertTrue(settings.cells.firstMatch.waitForExistence(timeout: 20), settings.debugDescription)
        // Expo Goで両方が前面と判定されることがある。設定画面を記録し、保存時に届いた状態を確認する。
        attachScreenshot()
        print("RETRY_BACKGROUND", mode, app.state.rawValue, settings.state.rawValue)
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30))
        let observed = find("active > background > active", timeout: 20)
        find("Note 000314159")
        attachScreenshot()
        print("RETRY_RECOVERED", mode, observed.label)
        app.terminate()
        try launch()
        find("Restored from SQLite", timeout: 100)
        find("Note 000314159")
        attachScreenshot()
        print("RETRY_RESTORED", mode, "000314159")
    }
}
