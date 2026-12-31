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
        find("Badge",timeout:120)
        let member = app.textViews.element(boundBy:0)
        let next = app.buttons.matching(NSPredicate(format:"label IN %@",["Next","次へ"])).firstMatch
        let done = app.buttons.matching(NSPredicate(format:"label IN %@",["Done","完了"])).firstMatch
        func focus(_ name: String) -> XCUIElement {
            app.textViews.matching(NSPredicate(format:"label BEGINSWITH %@ AND hasKeyboardFocus == 1",name)).firstMatch
        }
        func inspect(_ step: String) {
            Thread.sleep(forTimeInterval: 0.65)
            print("ACCESSORY_BUTTON",step,next.exists,done.exists,focus("Number").exists,member.value as? String ?? "")
            attachScreenshot()
        }
        attachScreenshot()
        print("UNLOCKED_WIDTH",member.frame.width)
        XCTAssertEqual(member.frame.width, app.frame.width - 36.0, accuracy: 1.0)
        member.tap()
        if !focus("Number").waitForExistence(timeout: 6) { member.coordinate(withNormalizedOffset: CGVector(dx:0.2,dy:0.5)).tap() }
        XCTAssertTrue(focus("Number").waitForExistence(timeout: 10),app.debugDescription)
        member.typeText("00012")
        expectValue("00012",in:member)
        XCTAssertTrue(next.wait(for: \.isHittable,toEqual:true,timeout:10),app.debugDescription)
        inspect("first")
        find("Lock").tap()
        find("Unlock")
        inspect("locked")
        let lockTitle = done.exists && !next.exists && focus("Number").exists
        if !focus("Number").exists { member.tap() }
        member.typeText("3")
        expectValue("000123",in:member)
        inspect("append")
        find("Unlock").tap()
        find("Lock")
        inspect("unlocked")
        XCTAssertTrue(next.wait(for: \.isHittable,toEqual:true,timeout:10),app.debugDescription)
        next.tap()
        find("Mail active")
        let mail = app.textViews.element(boundBy: 1)
        let keys = app.keyboards.keys
        print("MAIL_HAS_FOCUS", focus("Mail").exists)
        for key in ["a","@","b",".","c","o","m"] {
            XCTAssertTrue(keys[key].waitForExistence(timeout: 6), app.debugDescription)
            keys[key].tap()
        }
        expectValue("a@b.com",in:mail)
        print("MAIL_TYPED", mail.value as? String ?? "<empty>")
        expectValue("000123",in:member)
        attachScreenshot()
        print("ACCESSORY_RESULT",lockTitle)
        XCTAssertTrue(lockTitle,"Next did not change to Done")
        print("ACCESSORY_DONE",expoGo ? "expo" : "release")
    }
}
