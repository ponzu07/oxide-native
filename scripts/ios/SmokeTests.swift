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

        func capture(_ number: Int) {
            let png = XCUIScreen.main.screenshot().pngRepresentation
            let screenshot = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            screenshot.name = "oxide-\(number)"
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }

        let mode = expoGo ? "expo" : "release"
        try launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 90))
        func tapWhenReady(_ label: String, timeout: TimeInterval = 15) {
            let button = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: timeout), app.debugDescription)
            // Expo Goの起動中は、名前が現れてもタップ位置を計算できないことがある。
            let limit = Date().addingTimeInterval(30)
            var previous = CGRect.null
            while Date() < limit {
                if app.state == .runningForeground && button.exists {
                    let frame = button.frame
                    if !frame.isEmpty && frame == previous && app.frame.contains(frame)
                        && button.isEnabled && button.isHittable {
                        button.tap()
                        return
                    }
                    previous = frame
                } else {
                    previous = .null
                }
                Thread.sleep(forTimeInterval: 0.4)
            }
            XCTFail("タップできません \(label) \(previous)\n\(app.debugDescription)")
        }

        find("Catima", timeout: 140)
        let addButton = find("＋ カードを追加")
        print("ENTRY_HOME", mode, addButton.frame)
        capture(2)
        tapWhenReady("＋ カードを追加")
        find("カードを追加")
        find("バーコード形式    なし  ›").tap()
        find("QRコード").tap()
        find("カードを追加")
        let keyboard = app.keyboards.firstMatch
        let name = ["店名", "店名 店名またはカード名"]
        let number = ["会員番号", "会員番号 例 0012-AB"]
        let code = ["バーコードの値", "バーコードの値 空欄ならカード番号と同じ"]
        let memo = ["メモ", "メモ メモを入力"]

        func target(_ names: [String], focused: Bool = false) -> XCUIElement {
            let match = focused ? "label IN %@ AND hasKeyboardFocus == 1" : "label IN %@"
            let field = app.textViews.matching(NSPredicate(format: match, names)).firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 20), "\(names)\n\(app.debugDescription)")
            return field
        }
        func inspect(_ names: [String], _ index: Int) -> XCUIElement {
            let field = target(names, focused: true)
            XCTAssertTrue(keyboard.waitForExistence(timeout: 15), app.debugDescription)
            Thread.sleep(forTimeInterval: 0.8)
            let frame = field.frame
            let bottom = keyboard.frame.minY
            let save = find("保存")
            print("ENTRY_FIELD", mode, index, frame.minY, frame.maxY, save.frame.minY, save.frame.maxY, bottom, field.isHittable)
            capture(index)
            XCTAssertTrue(field.isHittable && frame.height > 0, app.debugDescription)
            XCTAssertTrue(save.isHittable, app.debugDescription)
            XCTAssertLessThanOrEqual(save.frame.maxY, bottom+1)
            XCTAssertLessThanOrEqual(frame.maxY, save.frame.minY+1)
            XCTAssertGreaterThanOrEqual(frame.minY, 0)
            return field
        }
        target(name).tap()
        var field = inspect(name, 3)
        field.typeText("Bookshop")
        expectValue("Bookshop", in: field)
        field.typeText("\n")
        field = inspect(number, 4)
        field.typeText("000314159")
        expectValue("000314159", in: field)
        field.typeText("\n")
        field = inspect(code, 5)
        field.typeText("\n")
        field = inspect(memo, 6)
        field.typeText("314\n159")
        expectValue("314\n159", in: field)
        tapWhenReady("保存")
        find("Bookshop")
        find("000314159")
        find("314\n159")
        print("ENTRY_SAVED", mode)
        capture(7)
        app.terminate()
        try launch()
        tapWhenReady("Bookshop", timeout: 140)
        find("000314159")
        find("314\n159")
        tapWhenReady("QRコード を表示")
        find("提示用バーコード")
        find("000314159")
        Thread.sleep(forTimeInterval: 0.45)
        capture(1)
        print("ENTRY_RESTORED", mode, "000314159")
    }
}
