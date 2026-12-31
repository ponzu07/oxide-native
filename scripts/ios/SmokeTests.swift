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
        find("Contact", timeout: 120)
        let names = ["Member", "Amount", "Phone", "Mail", "Site"]
        let values = ["000123", "4.25", "08012345678", "a@b.com", "https://a.jp"]
        func focused(_ name: String) -> XCUIElement {
            let wanted = NSPredicate(format: "label BEGINSWITH %@ AND hasKeyboardFocus == 1",name)
            return app.textViews.matching(wanted).firstMatch
        }
        func select(_ index: Int) {
            let item = app.textViews.element(boundBy: index)
            XCTAssertTrue(item.waitForExistence(timeout: 10), app.debugDescription)
            item.tap()
            if !focused(names[index]).waitForExistence(timeout: 6) {
                item.tap()
                XCTAssertTrue(focused(names[index]).waitForExistence(timeout: 10), app.debugDescription)
            }
        }
        func inspect(_ index: Int, _ step: String) {
            let keys = app.keyboards.keys.allElementsBoundByIndex.map { $0.label }
            print("PAD_KEYS",step,names[index],keys)
            attachScreenshot()
        }
        func verify(_ step: String) {
            for (i, name) in names.enumerated() {
                let item = app.textViews.element(boundBy:i)
                expectValue(values[i],in:item)
                print("PAD_VALUE",step,name,item.value as? String ?? "")
            }
        }
        let next = app.buttons.matching(NSPredicate(format:"label IN %@",["Next","次へ"])).firstMatch
        select(0)
        for (index,name) in names.enumerated() {
            let field = focused(name)
            XCTAssertTrue(field.waitForExistence(timeout: 12), app.debugDescription)
            field.typeText(index == 0 ? "000123456" : values[index])
            expectValue(values[index],in:field)
            inspect(index,"start")
            if index < 3 {
                XCTAssertTrue(next.wait(for: \.isHittable, toEqual: true, timeout: 10),app.debugDescription)
                next.tap()
            } else {
                field.typeText("\n")
            }
        }
        XCTAssertTrue(app.keyboards.firstMatch.wait(for: \.exists, toEqual: false, timeout: 10),app.debugDescription)
        verify("start")
        find("Switch").tap()
        find("Undo")
        verify("changed")
        select(0)
        inspect(0,"changed")
        next.tap()
        XCTAssertTrue(focused("Amount").waitForExistence(timeout: 10),app.debugDescription)
        inspect(1,"changed")
        let undo = find("Undo")
        if !undo.isHittable { app.swipeUp() }
        XCTAssertTrue(undo.wait(for: \.isHittable, toEqual: true, timeout: 10),app.debugDescription)
        undo.tap()
        find("Switch")
        verify("restored")
        attachScreenshot()
        print("PAD_DONE", expoGo ? "expo" : "release")
    }
}
