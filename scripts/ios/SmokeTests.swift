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
        case "catima":
            // 初回起動と再起動の直後は、ラベルが見えてもまだタップできないことがある。
            func tapAfterLaunch(_ label: String) {
                let button = find(label, timeout: 120)
                XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 30), app.debugDescription)
                button.tap()
            }
            for round in 1...3 {
                find("最初のカードを追加", timeout: 120)
                tapAfterLaunch("＋ カードを追加")
                let fields = [
                    (app.textFields, "店名またはカード名", "Bookshop"),
                    (app.textViews, "会員番号", "000314159"),
                    (app.textViews, "バーコードの値", "BK-000159"),
                ]
                func editorField(_ inputs: XCUIElementQuery, _ name: String) -> XCUIElement {
                    let field = inputs.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
                    XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
                    return field
                }
                for (inputs, name, value) in fields {
                    let field = editorField(inputs, name)
                    field.tap()
                    // 直前の入力欄にフォーカスが残っている間は次の文字を送らない。
                    let focus = NSPredicate(format: "label BEGINSWITH %@ AND hasKeyboardFocus == 1", name)
                    let focused = inputs.matching(focus).firstMatch
                    if !focused.waitForExistence(timeout: 10) {
                        field.tap()
                        XCTAssertTrue(focused.waitForExistence(timeout: 10))
                    }
                    field.typeText(value)
                    // キー送信が終わっても、入力欄にはまだ途中の文字列が見えることがある。
                    if field.value as? String != value {
                        let typed = NSPredicate(format: "label == %@ AND value == %@", name, value)
                        let filled = inputs.matching(typed).firstMatch
                        XCTAssertTrue(filled.waitForExistence(timeout: 5), app.debugDescription)
                    }
                    XCTAssertEqual(field.value as? String, value)
                    if name == "会員番号" || name == "バーコードの値" {
                        field.typeText("\n")
                        XCTAssertTrue(focused.wait(for: \.exists, toEqual: false, timeout: 6), app.debugDescription)
                        XCTAssertEqual(field.value as? String, value)
                    }
                }
                find("バーコード形式    なし  ›").tap()
                find("QRコード").tap()
                for (inputs, name, value) in fields {
                    XCTAssertEqual(editorField(inputs, name).value as? String, value)
                }
                find("保存").tap()
                find("000314159")
                find("☆").tap()
                find("★")
                app.terminate()
                try launch()
                tapAfterLaunch("★ Bookshop")
                find("000314159")
                find("QRコード を表示").tap()
                find("提示用バーコード")
                find("BK-000159")
                let code = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
                code.lifetime = .keepAlways
                add(code)
                find("閉じる").tap()
                find("削除").tap()
                find("削除する").tap()
                find("最初のカードを追加")
                print("OXIDE_IDENTIFIERS_OK", round)
            }
        default:
            XCTFail("Unknown example")
        }

        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
