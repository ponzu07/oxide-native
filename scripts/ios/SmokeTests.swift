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

        try launch()
        switch try XCTUnwrap(env["OXIDE_EXAMPLE"]) {
        case "counter":
            find("0", timeout: 120)
            for (button, count) in [("+", "1"), ("-", "0"), ("-", "-1"), ("+", "0")] {
                find(button).tap()
                find(count)
            }
        case "todo":
            find("マイタスク", timeout: 120)
            find("タスクはまだありません")
            let field = app.textFields.firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)

            // Expo Goの起動直後は、入力欄が見えてもキーボードの準備が終わっていない。
            func focusField() {
                let focused = app.textFields.matching(NSPredicate(format: "hasKeyboardFocus == 1")).firstMatch
                if focused.exists { return }
                field.tap()
                if !focused.waitForExistence(timeout: 10) {
                    field.tap()
                    XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
                }
            }

            focusField()
            var title = ""
            for digit in "314159" {
                field.typeText(String(digit))
                title.append(digit)
                XCTAssertEqual(field.value as? String, title)
            }
            find("追加").tap()
            find(title)
            find("編集").tap()
            find("保存")
            XCTAssertEqual(field.value as? String, title)
            focusField()
            field.typeText("2")
            title += "2"
            XCTAssertEqual(field.value as? String, title)
            find("保存").tap()
            find(title)
            find("○").tap()
            find("✓")
            find("未完了").tap()
            find("未完了のタスクはありません")
            find("完了").tap()
            find(title)

            app.terminate()
            try launch()
            find("マイタスク", timeout: 120)
            find(title)
            find("✓")
            find("削除").tap()
            find("タスクはまだありません")
            find("元に戻す").tap()
            find(title)
            find("削除").tap()
            find("タスクはまだありません")
        default:
            XCTFail("Unknown example")
        }

        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
