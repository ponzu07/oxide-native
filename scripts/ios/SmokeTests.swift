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


        XCTAssertTrue(expoGo)
        for cycle in 1...6 {
            let launchTime = Date()
            try launch()
            find("0", timeout: 120)
            let first = find("+")
            print("COLD_BUTTON", cycle, "found", Date().timeIntervalSince(launchTime))
            if cycle.isMultiple(of: 2) {
                XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20))
                let until = Date().addingTimeInterval(20)
                while !first.isHittable && Date() < until {
                    Thread.sleep(forTimeInterval: 0.1)
                }
                XCTAssertTrue(first.isHittable, app.debugDescription)
                attachScreenshot()
            }
            first.tap()
            let one = app.descendants(matching: .any).matching(NSPredicate(format: "label == '1'")).firstMatch
            let reached = one.waitForExistence(timeout: 15)
            print("COLD_BUTTON", cycle, "first", reached)
            attachScreenshot()
            XCTAssertTrue(reached, app.debugDescription)
            for (label, result) in [("-", "0"), ("-", "-1"), ("+", "0")] {
                find(label).tap()
                find(result)
            }
            print("COLD_BUTTON", cycle, "complete", Date().timeIntervalSince(launchTime))
            app.terminate()
        }
    }
}
