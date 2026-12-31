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
        find("Access", timeout: 120)
        let shop = app.textViews.element(boundBy: 0)
        let member = app.textViews.element(boundBy: 1)
        let note = app.textViews.element(boundBy: 2)
        func typeKey(_ name: String) {
            let key = app.keyboards.keys[name].firstMatch
            XCTAssertTrue(key.waitForExistence(timeout:10),app.debugDescription)
            key.tap()
        }
        func record(_ step: String, _ number: String, _ memo: String) {
            let predicate = NSPredicate(format: "hasKeyboardFocus == 1")
            let focus = app.textViews.matching(predicate).firstMatch
            let label = focus.exists ? focus.label : "?"
            print("LOCK_FORM",step,shop.value as? String ?? "-",member.value as? String ?? "-",note.value as? String ?? "-",label)
            expectValue("a",in:shop)
            expectValue(number,in:member)
            if !memo.isEmpty { expectValue(memo,in:note) }
            attachScreenshot()
        }
        func advance() {
            shop.tap()
            XCTAssertTrue(app.keyboards.keys["a"].firstMatch.waitForExistence(timeout:10),app.debugDescription)
            app.typeText("\n")
        }
        func press(_ name:String) {
            let item = find(name)
            if !item.isHittable { app.swipeUp() }
            item.tap()
        }
        attachScreenshot()
        shop.tap()
        typeKey("a")
        expectValue("a",in:shop)
        app.typeText("\n")
        for k in ["0","0","0","1","2"] { typeKey(k) }
        record("start","00012","")
        press("Lock")
        find("Unlock")
        advance()
        typeKey("x")
        record("skipped","00012","x")
        press("Unlock")
        find("Lock")
        advance()
        typeKey("3")
        record("next","000123","x")
        press("Lock")
        find("Unlock")
        press("Unlock")
        find("Lock")
        member.coordinate(withNormalizedOffset:CGVector(dx:0.85,dy:0.5)).tap()
        typeKey("4")
        record("tap","0001234","x")
        press("Review")
        find("Saved a 0001234 x")
        attachScreenshot()
        print("LOCK_FORM_DONE",expoGo ? "expo" : "release")
    }
}
