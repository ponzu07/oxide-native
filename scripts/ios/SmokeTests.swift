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
        find("Entry 1 / 11", timeout: 120)
        let names = ["Family","Given","Company","Country","State","City","Street","Apartment","Delivery","Memo"]
        func focused(_ name: String) -> XCUIElement {
            let wanted = NSPredicate(format: "label BEGINSWITH %@ AND hasKeyboardFocus == 1",name)
            return app.textViews.matching(wanted).firstMatch
        }
        let first = app.textViews.firstMatch
        first.tap()
        if !focused(names[0]).waitForExistence(timeout: 5) { first.tap() }
        let keyboard = app.keyboards.firstMatch
        let bar = app.statusBars.firstMatch
        var hidden: [String] = []
        func show(_ i: Int, _ name: String) -> XCUIElement {
            let field = app.textViews.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
            XCTAssertTrue(focused(name).waitForExistence(timeout: 12), "Missing focused field \(name)\n\(app.debugDescription)")
            XCTAssertTrue(keyboard.waitForExistence(timeout: 6),app.debugDescription)
            Thread.sleep(forTimeInterval: 0.8)
            let rect = field.frame
            let safeTop = bar.exists ? bar.frame.maxY : app.frame.minY
            let upper = keyboard.frame.minY
            let accessory = app.scrollViews.allElementsBoundByIndex.map { $0.frame }.filter {
                $0.height > 0 && $0.height <= 100 && abs($0.maxY - upper) < 1
            }
            let bottom = accessory.map { $0.minY }.min() ?? upper
            let visible = rect.height > 0 && rect.minY >= safeTop - 1 && rect.maxY <= bottom + 1 && field.isHittable
            if !visible { hidden.append(name) }
            print("FIELD_RECT", i,name,rect.minY,rect.maxY,safeTop,bottom,keyboard.frame.height,visible)
            attachScreenshot()
            return field
        }
        func advance(_ i: Int) {
            let title = i + 1 == names.count ? "done" : "next"
            let enter = keyboard.descendants(matching: .any).matching(
                NSPredicate(format:"label ==[c] %@ OR identifier ==[c] %@",title,title)).firstMatch
            let direct = enter.exists && enter.isHittable
            print("FIELD_ACTION", i,title,direct)
            if direct { enter.tap() }
            else { app.typeText("\n") }
        }
        for (i, name) in (names + [names[0]]).enumerated() {
            let field = show(i,name)
            if i == names.count {
                expectValue("000",in:field)
            } else {
                let value = "00" + String(i)
                app.typeText(value)
                expectValue(value,in:field)
                print("FIELD_VALUE",name,value)
                if name == "Memo" {
                    XCUIDevice.shared.orientation = .landscapeRight
                    let wide = show(11,name)
                    expectValue(value,in:wide)
                    app.typeText("3")
                    expectValue(value+"3",in:wide)
                    XCUIDevice.shared.orientation = .portrait
                    expectValue(value+"3",in:show(12,name))
                    print("FIELD_ROTATE",name,value+"3")
                }
                advance(i)
            }
        }
        print("FIELD_HIDDEN",hidden)
        XCTAssertTrue(hidden.isEmpty,"Hidden fields \(hidden)")
        print("FIELDS_DONE",expoGo ? "expo" : "release")
    }
}
