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

        func copyText(startingWith prefix: String) {
            let preview = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
            XCTAssertTrue(preview.waitForExistence(timeout: 10), app.debugDescription)
            preview.press(forDuration: 1)
            let copy = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label IN %@", ["Copy", "コピー"])).firstMatch
            XCTAssertTrue(copy.waitForExistence(timeout: 10), app.debugDescription)
            copy.tap()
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
        find("Membership", timeout: 120)
        let first = app.textViews.element(boundBy: 0)
        let number = app.textViews.element(boundBy: 1)
        func aim(_ field: XCUIElement, _ prefix: String = "Name") {
            let predicate = NSPredicate(format:"label BEGINSWITH %@ AND hasKeyboardFocus == 1",prefix)
            let focused = app.textViews.matching(predicate).firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
            field.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
            if !focused.waitForExistence(timeout: 5) {
                field.tap()
                XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
            }
        }
        func check(_ step: String, _ text: String, _ field: XCUIElement) {
            print("LIMIT_EARLY", step, field.value as? String ?? "<empty>")
            expectValue(text, in: field)
            let current = field.value as? String
            XCTAssertEqual(current,text,app.debugDescription)
            print("CHECK_LIMIT",step,current ?? "<empty>")
            print("LIMIT_VALUE", step, text, text.utf16.count)
            attachScreenshot()
        }
        func action(_ name: String) {
            let button = find(name)
            if !button.isHittable { app.swipeUp() }
            XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 10), app.debugDescription)
            button.tap()
        }
        attachScreenshot()
        copyText(startingWith: "東京📚本店")
        print("COPIED_LIMIT")
        aim(first)
        first.tap()
        let paste = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN %@", ["Paste", "ペースト"])).firstMatch
        if !paste.waitForExistence(timeout: 5) { first.press(forDuration: 1) }
        XCTAssertTrue(paste.waitForExistence(timeout: 10), app.debugDescription)
        paste.tap()
        check("paste", "東京📚本店A", first)
        first.typeText("12")
        check("full", "東京📚本店A1", first)
        action("Lock number")
        find("Edit number")
        check("lowered", "東京📚本店A1", first)
        if !first.isHittable { app.swipeDown() }
        aim(first)
        first.typeText("3")
        check("stillFull", "東京📚本店A1", first)
        let backspace = XCUIKeyboardKey.delete.rawValue
        first.typeText(backspace + backspace)
        check("shorter", "東京📚本店", first)
        first.typeText(backspace + backspace)
        check("limit", "東京📚", first)
        first.typeText("4")
        check("oneMore", "東京📚", first)
        action("Edit number")
        find("Lock number")
        if !first.isHittable { app.swipeDown() }
        aim(first)
        first.typeText("12345")
        check("longer", "東京📚1234", first)
        print("LIMIT_ENABLED", number.isEnabled, number.isHittable)
        number.tap()
        let keys = app.keyboards.keys
        let active = app.textViews.matching(NSPredicate(format:"hasKeyboardFocus == 1")).firstMatch
        print("LIMIT_NUMBER_ACTIVE",active.exists ? active.label : "?")
        for digit in ["0","0","0","1","2","3","4","5"] {
            let key = keys[digit].firstMatch
            XCTAssertTrue(key.waitForExistence(timeout: 8), app.debugDescription)
            key.tap()
        }
        expectValue("東京📚1234", in:first)
        check("zeros", "000123", number)
        action("Lock number")
        find("Edit number")
        action("Saved name")
        check("restore", "東京📚駅前図書館", first)
        action("Clear name")
        if !first.isHittable { app.swipeDown() }
        aim(first)
        first.typeText("00123")
        check("afterClear", "0012", first)
        print("LIMIT_DONE", expoGo ? "expo" : "release")
    }
}
