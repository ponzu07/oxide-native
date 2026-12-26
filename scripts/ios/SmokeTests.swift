import XCTest

final class SmokeTests: XCTestCase {
    @MainActor
    func testExample() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        let bundle = try XCTUnwrap(env["OXIDE_BUNDLE_ID"])
        let app = XCUIApplication(bundleIdentifier: bundle)
        let expoGo = bundle == "host.exp.Exponent"
        if expoGo {
            // Expo CLIで開いた画面を使う。通常起動するとExpo Goのホーム画面に戻る。
            app.activate()
        } else {
            app.launch()
        }

        @discardableResult
        func find(_ label: String) -> XCUIElement {
            let query = NSPredicate(format: "label == %@", label)
            let element = app.descendants(matching: .any).matching(query).firstMatch
            XCTAssertTrue(element.waitForExistence(timeout: 15), "Missing \(label)\n\(app.debugDescription)")
            return element
        }

        switch try XCTUnwrap(env["OXIDE_EXAMPLE"]) {
        case "counter":
            find("0")
            for (button, count) in [("+", "1"), ("-", "0"), ("-", "-1"), ("+", "0")] {
                find(button).tap()
                find(count)
            }
        case "todo":
            find("タスクはまだありません")
            let field = app.textFields.firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
            field.tap()
            field.typeText("314159")
            find("追加").tap()
            find("314159")
            find("○").tap()
            find("✓")
            find("未完了").tap()
            find("未完了のタスクはありません")
            find("完了").tap()
            find("314159")

            app.terminate()
            if expoGo {
                let url = "exp://127.0.0.1:8081?__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1"
                app.open(try XCTUnwrap(URL(string: url)))
            } else {
                app.launch()
            }
            find("314159")
            find("✓")
            find("削除").tap()
            find("タスクはまだありません")
            find("元に戻す").tap()
            find("314159")
        default:
            XCTFail("Unknown example")
        }

        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
