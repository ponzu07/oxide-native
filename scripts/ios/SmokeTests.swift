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
        find("New card", timeout: 120)
        let inputs = [("card-name","Card name","Library"),("card-number","Card number","000314159"),("card-note","Note","Books")]
        func field(_ name:String) -> XCUIElement {
            let query = NSPredicate(format:"identifier == %@",name)
            let item = app.textViews.matching(query).firstMatch
            XCTAssertTrue(item.waitForExistence(timeout:10),app.debugDescription)
            XCTAssertEqual(item.identifier,name)
            return item
        }
        let preview = app.buttons["card-preview"]
        XCTAssertTrue(preview.waitForExistence(timeout:10),app.debugDescription)
        XCTAssertEqual(preview.identifier,"card-preview")
        XCTAssertEqual(preview.label,"Preview")
        XCTAssertFalse(preview.isEnabled)
        attachScreenshot()
        for (id,label,value) in inputs {
            let item = field(id)
            if id == "card-number" {
                print("NUMBER_LABEL_EMPTY",item.label)
                XCTAssertEqual(item.label,label)
            }
            XCTAssertTrue(item.label.hasPrefix(label),app.debugDescription)
            item.tap()
            if !app.keyboards.firstMatch.waitForExistence(timeout: 5) { item.tap() }
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout:10),app.debugDescription)
            item.typeText(value)
            expectValue(value,in:field(id))
            XCTAssertEqual(field(id).label,label)
            if id == "card-number" { print("NUMBER_LABEL_TYPED",field(id).label) }
            print("TEST_ID",id,value)
            attachScreenshot()
        }
        XCTAssertTrue(preview.isEnabled)
        if !preview.isHittable { app.swipeUp() }
        preview.tap()
        let number = app.staticTexts["saved-number"]
        XCTAssertTrue(number.waitForExistence(timeout:10),app.debugDescription)
        XCTAssertEqual(number.identifier,"saved-number")
        XCTAssertEqual(number.label,"000314159")
        print("TEST_ID",number.identifier,number.label)
        let edit = app.buttons["card-edit"]
        XCTAssertTrue(edit.waitForExistence(timeout:10),app.debugDescription)
        XCTAssertEqual(edit.identifier,"card-edit")
        XCTAssertEqual(edit.label,"Edit")
        attachScreenshot()
        edit.tap()
        for (id,label,value) in inputs {
            let item = field(id)
            expectValue(value,in:item)
            XCTAssertEqual(item.label,label)
            if id == "card-number" { print("NUMBER_LABEL_RESTORED",item.label) }
            print("ID_RETAINED",id,value)
        }
        attachScreenshot()
        print("ID_DONE",expoGo ? "expo" : "release")
    }
}
