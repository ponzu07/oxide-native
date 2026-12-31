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

        // 読み上げ対象外の挿絵は、案内文の上に鉛筆の黄色が描かれるかを調べる。
        try launch()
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
            find("最初のカードを追加", timeout: 120)
            find("＋ カードを追加")
            // 一覧内と画面下部の両方の入口を試す。
            tapWhenReady(expoGo ? "最初のカードを追加" : "＋ カードを追加")
            find("カードを追加")
            if !expoGo { find("PDFから読取") }
            func editorField(_ labels: [String]) -> XCUIElement {
                let field = app.textViews.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
                XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
                return field
            }
            let name = ["店名", "店名 店名またはカード名"]
            let member = ["会員番号", "会員番号 例 0012-AB"]
            func fill(_ labels: [String], _ value: String) {
                let f = editorField(labels)
                let current = app.textViews.matching(NSPredicate(format: "label IN %@ AND hasKeyboardFocus == 1", labels)).firstMatch
                f.tap()
                if !current.waitForExistence(timeout: 8) {
                    f.tap()
                    XCTAssertTrue(current.waitForExistence(timeout: 10), app.debugDescription)
                }
                f.typeText(value)
                expectValue(value, in: f)
            }
            fill(name, "Cafe")
            fill(member, "0012")
            find("保存").tap()
            find("0012")
            tapWhenReady("戻る")
            find("Cafe")
            tapWhenReady("＋ カードを追加")
            find("カードを追加")
            fill(name, "Bookshop")
            fill(member, "00031")
            let field = editorField(member)
            let focused = app.textViews.matching(NSPredicate(format: "label IN %@ AND hasKeyboardFocus == 1", member)).firstMatch
            let watch = FileManager.default.temporaryDirectory
            let trial = try XCTUnwrap(env["OXIDE_TRIAL"])
            func changeSource(_ name: String) throws {
                print("CARD_REQUEST",name)
                let file = watch.appendingPathComponent(trial + "-" + name)
                try Data(name.utf8).write(to: file, options: .atomic)
                let deadline = Date().addingTimeInterval(120)
                while !FileManager.default.fileExists(atPath: file.path + ".ok") {
                    guard Date() < deadline else {
                        XCTFail("入力を保ったまま更新できません " + name)
                        return
                    }
                    Thread.sleep(forTimeInterval: 0.5)
                }
            }
            func check(_ name: String, _ value: String, _ button: String) {
                find(button, timeout: 45)
                expectValue(value, in: field)
                XCTAssertTrue(focused.waitForExistence(timeout: 5),app.debugDescription)
                print("CARD_FIELD",name,field.value as? String ?? "",button,focused.exists)
                attachScreenshot()
            }

            check("ready","00031","カードを追加")
            try changeSource("first")
            check("changed","00031","カードを登録")
            try changeSource("fault")
            check("preserved","00031","カードを登録")
            field.typeText("4")
            check("append","000314","カードを登録")
            try changeSource("empty")
            check("refused","000314","カードを登録")
            field.typeText("15")
            check("again","00031415","カードを登録")
            try changeSource("fixed")
            try changeSource("back")
            check("fixed","00031415","カードを追加")
            field.typeText("9")
            check("final","000314159","カードを追加")
            find("バーコード形式    なし  ›").tap()
            find("QRコード").tap()
            expectValue("000314159", in: editorField(member))
            find("保存").tap()
            find("000314159")
            find("お気に入りに追加").tap()
            find("お気に入りから外す")
            app.terminate()
            try launch()
            find("Cafe",timeout:120)
            tapWhenReady("★ Bookshop", timeout: 120)
            tapWhenReady("QRコード を表示")
            find("提示用バーコード")
            find("000314159")
            print("CARD_SAVED","000314159")
            attachScreenshot()
            tapWhenReady("閉じる")
            tapWhenReady("戻る")
            tapWhenReady("Cafe")
            find("0012")
            print("CARD_KEPT","0012")
            attachScreenshot()
    }
}
