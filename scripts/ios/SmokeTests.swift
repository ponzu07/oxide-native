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

        let title = find("Catima", timeout: 140)
        let library = find("図書館")
        let second = find("書店新宿支店")
        let sort = find("並べ替え")
        let group = find("グループ")
        let small = find("会員証")
        let qr = find("QRコード")
        find("2件")
        capture(2)
        print("LARGE_HOME", mode, title.frame, sort.frame, group.frame, library.frame, small.frame, qr.frame)
        XCTAssertLessThanOrEqual(title.frame.maxY, sort.frame.minY)
        XCTAssertLessThanOrEqual(sort.frame.maxY, group.frame.minY)
        XCTAssertLessThanOrEqual(group.frame.maxY, library.frame.minY)
        for button in [library, second, small, qr] {
            XCTAssertTrue(app.frame.contains(button.frame) && button.isHittable, app.debugDescription)
        }
        tapWhenReady("会員証")
        find("001421356")
        capture(3)
        tapWhenReady("戻る")
        let search = app.textViews.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 15), app.debugDescription)
        let focused = app.textViews.matching(NSPredicate(format: "hasKeyboardFocus == 1")).firstMatch
        search.tap()
        XCTAssertTrue(focused.waitForExistence(timeout: 15), app.debugDescription)
        search.typeText("000314")
        expectValue("000314", in: search)
        find("1件  クリア")
        let only = find("書店新宿支店")
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertTrue(sort.wait(for: \.exists, toEqual: false, timeout: 15), app.debugDescription)
        XCTAssertFalse(library.exists)
        XCTAssertLessThanOrEqual(only.frame.maxY, keyboard.frame.minY)
        capture(4)
        print("LARGE_SEARCH", mode, search.value ?? "", only.frame, keyboard.frame.minY)
        tapWhenReady("書店新宿支店")
        find("000314159")
        capture(5)
        tapWhenReady("QRコード を表示")
        find("提示用バーコード")
        find("000314159")
        capture(1)
        tapWhenReady("閉じる")
        tapWhenReady("戻る")
        XCTAssertTrue(search.waitForExistence(timeout: 15), app.debugDescription)
        expectValue("000314", in: search)
        tapWhenReady("1件  クリア")
        find("2件")
        find("図書館")
        find("QRコード")
        find("並べ替え")
        capture(6)
        print("LARGE_RESTORED", mode)
    }
}
