import XCTest

final class SmokeTests: XCTestCase {
    @MainActor
    func testExample() throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        let app = XCUIApplication(bundleIdentifier: try XCTUnwrap(env["OXIDE_BUNDLE_ID"]))
        app.launch()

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
            app.launch()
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
