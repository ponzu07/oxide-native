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

        func expectValue(_ text: String, in field: XCUIElement) {
            // キーの送信後も途中の値が返ることがある。再入力せずに同じ欄の反映を待つ。
            if field.value as? String != text {
                let typed = NSPredicate(format: "value == %@", text)
                let filled = XCTNSPredicateExpectation(predicate: typed, object: field)
                wait(for: [filled], timeout: 15)
            }
            XCTAssertEqual(field.value as? String, text, app.debugDescription)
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


        let stage = try XCTUnwrap(env["OXIDE_LABEL_STAGE"])
        XCTAssertTrue(["expo", "original", "update"].contains(stage))
        XCTAssertEqual(expoGo, stage == "expo")
        if !expoGo { XCTAssertEqual(bundle, "jp.example.library") }
        try launch()
        find("Notebook", timeout: 120)
        func noteField(_ name: String) -> XCUIElementQuery {
            app.textViews.matching(NSPredicate(format: "label BEGINSWITH %@", name))
        }
        let title = noteField("Title").firstMatch
        let body = noteField("Body").firstMatch
        let lines = "314\n\n159"
        let saved = NSPredicate(format: "label BEGINSWITH %@ AND value == %@", "Body", lines)
        if stage != "update" {
            XCTAssertNotEqual(title.value as? String, "2028")
            let hasFocus = NSPredicate(format: "hasKeyboardFocus == 1")
            let focused = noteField("Title").matching(hasFocus).firstMatch
            let cutoff = Date().addingTimeInterval(30)
            while !title.isHittable && Date() < cutoff { Thread.sleep(forTimeInterval: 0.3) }
            XCTAssertTrue(title.isHittable)
            title.tap()
            if !focused.waitForExistence(timeout: 5) { title.tap() }
            XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
            title.typeText("2028\n")
            XCTAssertTrue(noteField("Body").matching(hasFocus).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            body.typeText(lines)
            XCTAssertTrue(app.textViews.matching(saved).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            print("LABEL_WRITTEN", stage)
            app.terminate()
            try launch()
            find("Notebook", timeout: 120)
        }
        expectValue("2028", in: title)
        XCTAssertTrue(app.textViews.matching(saved).firstMatch.waitForExistence(timeout: 15), app.debugDescription)
        attachScreenshot()
        find("Read").tap()
        find("Edit")
        find("2028")
        attachScreenshot()
        print("LABEL_STORED", stage, "2028", "314", "159")
        app.terminate()
    }
}
