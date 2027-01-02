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
        func hasPencil(above label: XCUIElement) -> Bool {
            let frame = label.frame
            guard let image = XCUIScreen.main.screenshot().image.cgImage else { return false }
            let scale = CGFloat(image.width) / app.frame.width
            let area = CGRect(x: frame.midX - 80, y: frame.minY - 112, width: 160, height: 112)
            let pixels = area.applying(CGAffineTransform(scaleX: scale, y: scale))
            guard let crop = image.cropping(to: pixels),
                  let context = CGContext(data: nil, width: 80, height: 56, bitsPerComponent: 8, bytesPerRow: 320,
                                          space: CGColorSpaceCreateDeviceRGB(),
                                          bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.draw(crop, in: CGRect(x: 0, y: 0, width: 80, height: 56))
            guard let bytes = context.data?.assumingMemoryBound(to: UInt8.self) else { return false }
            return withExtendedLifetime(context) {
                var count = 0
                for i in stride(from: 0, to: 80 * 56 * 4, by: 4) {
                    let red = Int(bytes[i]), green = Int(bytes[i + 1]), blue = Int(bytes[i + 2])
                    if red > 170 && green > 85 && red > blue + 90 && green > blue + 35 { count += 1 }
                }
                return count >= 12
            }
        }

        // 起動直後のタップは、ボタンが画面に描かれるまで待つ。
        func titleIsVisible(_ button: XCUIElement) -> Bool {
            guard let image = button.screenshot().image.cgImage else { return false }
            var pixels = [UInt8](repeating: 0, count: 192 * 48)
            let sampled = pixels.withUnsafeMutableBytes { buffer in
                guard let context = CGContext(data: buffer.baseAddress, width: 192, height: 48,
                                              bitsPerComponent: 8, bytesPerRow: 192,
                                              space: CGColorSpaceCreateDeviceGray(),
                                              bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
                // 角の丸みと周囲の色を拾わないよう左右の1/8ずつを除く。
                context.draw(image, in: CGRect(x: -32, y: 0, width: 256, height: 48))
                return true
            }
            guard sampled else { return false }
            // ライトとダークの両方で背景と文字を確認する。
            let dark = pixels.filter { $0 < 96 }.count
            let light = pixels.filter { $0 > 160 }.count
            print("初回ボタンの描画 dark=\(dark) light=\(light)")
            return dark >= 24 && light >= 24
        }
        func tapWhenReady(_ label: String, timeout: TimeInterval = 15, checkTitle: Bool = false) {
            let button = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: timeout), app.debugDescription)
            // 最初の座標の取得と、その後の位置の安定を別々に待つ。
            let lookupLimit = Date().addingTimeInterval(30)
            var stabilityLimit: Date?
            var previous = CGRect.null
            while Date() < (stabilityLimit ?? lookupLimit) {
                if app.state == .runningForeground && button.exists {
                    let frame = button.frame
                    if stabilityLimit == nil && !frame.isEmpty {
                        stabilityLimit = Date().addingTimeInterval(30)
                    }
                    if !frame.isEmpty && frame == previous && app.frame.contains(frame)
                        && button.isEnabled && button.isHittable
                        && (!checkTitle || titleIsVisible(button)) {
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

        try launch()
        switch try XCTUnwrap(env["OXIDE_EXAMPLE"]) {
        case "counter":
            find("0", timeout: 120)
            tapWhenReady("+", checkTitle: true)
            find("1")
            for (button, count) in [("-", "0"), ("-", "-1"), ("+", "0")] {
                find(button).tap()
                find(count)
            }
        case "form":
            find("New card", timeout: 120)
            let preview = find("Preview")
            XCTAssertEqual(preview.identifier, "card-preview")
            XCTAssertFalse(preview.isEnabled)
            func fieldQuery(_ id: String) -> XCUIElementQuery {
                app.textViews.matching(NSPredicate(format: "identifier == %@", id))
            }
            let inputs = [
                (fieldQuery("card-name"), "Card name", "Library"),
                (fieldQuery("card-number"), "Card number", "000314159"),
                (fieldQuery("card-note"), "Note", "Books")
            ]
            for (i, (query, name, text)) in inputs.enumerated() {
                let field = query.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
                XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
                let focus = NSPredicate(format: "label BEGINSWITH %@ AND hasKeyboardFocus == 1", name)
                let active = query.matching(focus).firstMatch
                if i == 0 {
                    XCTAssertEqual(field.label, name)
                    field.tap()
                    if !active.waitForExistence(timeout: 5) { field.tap() }
                }
                XCTAssertTrue(active.waitForExistence(timeout: 10), app.debugDescription)
                field.typeText(text)
                let filled = query.matching(NSPredicate(format: "label == %@ AND value == %@ AND hasKeyboardFocus == 1", name, text)).firstMatch
                XCTAssertTrue(filled.waitForExistence(timeout: 10), app.debugDescription)
                if i == 0 {
                    XCTAssertFalse(preview.isEnabled)
                } else if i == 1 {
                    XCTAssertTrue(preview.wait(for: \.isEnabled, toEqual: true, timeout: 10), app.debugDescription)
                }
                field.typeText("\n")
            }
            for (_, _, text) in inputs { find(text) }
            attachScreenshot()
            let edit = find("Edit")
            XCTAssertEqual(edit.identifier, "card-edit")
            edit.tap()
            find("New card")
            for (query, name, text) in inputs {
                let filled = NSPredicate(format: "label BEGINSWITH %@ AND value == %@", name, text)
                XCTAssertTrue(query.matching(filled).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            }
            XCTAssertTrue(find("Preview").isEnabled)
        case "notes":
            find("Notebook", timeout: 120)
            func noteField(_ name: String) -> XCUIElementQuery {
                app.textViews.matching(NSPredicate(format: "label BEGINSWITH %@", name))
            }
            let title = noteField("Title").firstMatch
            let body = noteField("Body").firstMatch
            let hasFocus = NSPredicate(format: "hasKeyboardFocus == 1")
            let focused = noteField("Title").matching(hasFocus).firstMatch
            title.tap()
            if !focused.waitForExistence(timeout: 5) { title.tap() }
            XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
            title.typeText("2028\n")
            XCTAssertTrue(noteField("Body").matching(hasFocus).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            let lines = "314\n\n159"
            body.typeText(lines)
            let saved = NSPredicate(format: "label BEGINSWITH %@ AND value == %@", "Body", lines)
            XCTAssertTrue(app.textViews.matching(saved).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            find("Read").tap()
            find("Edit")
            find("2028")
            copyText(startingWith: "314")
            app.terminate()
            try launch()
            find("Notebook", timeout: 120)
            XCTAssertEqual(title.value as? String, "2028")
            XCTAssertTrue(app.textViews.matching(saved).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            find("Read").tap()
            func choose(_ label: String) {
                find("Clear note").tap()
                let alert = app.alerts["Clear this note?"]
                XCTAssertTrue(alert.waitForExistence(timeout: 10), app.debugDescription)
                let choice = alert.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
                XCTAssertTrue(choice.wait(for: \.isHittable, toEqual: true, timeout: 10), app.debugDescription)
                choice.tap()
                XCTAssertTrue(alert.wait(for: \.exists, toEqual: false, timeout: 10), app.debugDescription)
            }
            choose("Cancel")
            find("2028")
            let keptBody = NSPredicate(format: "label BEGINSWITH %@ AND label ENDSWITH %@", "314", "159")
            XCTAssertTrue(app.staticTexts.matching(keptBody).firstMatch.waitForExistence(timeout: 10), app.debugDescription)
            choose("Clear")
            find("Notebook")
            app.terminate()
            try launch()
            find("Notebook", timeout: 120)
            XCTAssertFalse(find("Read").isEnabled)
            XCTAssertFalse(app.textViews.matching(saved).firstMatch.exists)
        case "todo":
            // 前の試験が横向きで中断すると、空の一覧で挿絵を省く高さのまま起動する。
            XCUIDevice.shared.orientation = .portrait
            find("マイタスク", timeout: 120)
            XCTAssertGreaterThan(app.frame.height, app.frame.width, app.debugDescription)
            let message = find("タスクはまだありません")
            let deadline = Date().addingTimeInterval(15)
            while !hasPencil(above: message) {
                guard Date() < deadline else {
                    XCTFail("一覧が空のときの挿絵を読み込めません")
                    return
                }
                Thread.sleep(forTimeInterval: 0.4)
            }
            attachScreenshot()
            let field = app.textViews.firstMatch
            XCTAssertTrue(field.waitForExistence(timeout: 10), app.debugDescription)
            XCTAssertEqual(field.label, "新しいタスク")

            // Expo Goの起動直後は、入力欄が見えてもキーボードの準備が終わっていない。
            let focused = app.textViews.matching(NSPredicate(format: "hasKeyboardFocus == 1")).firstMatch
            func focusField() {
                if focused.exists { return }
                field.tap()
                if !focused.waitForExistence(timeout: 10) {
                    field.tap()
                    XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
                }
            }

            func appendAfterEdit(_ text: String) {
                XCTAssertTrue(focused.waitForExistence(timeout: 10), app.debugDescription)
                field.typeText(text)
            }

            func submit() {
                field.typeText("\n")
                XCTAssertTrue(focused.wait(for: \.exists, toEqual: false, timeout: 10), app.debugDescription)
            }

            func rotate(_ orientation: UIDeviceOrientation, value: String, action: String) {
                XCUIDevice.shared.orientation = orientation
                let button = find(action)
                let keyboard = app.keyboards.firstMatch
                let limit = Date().addingTimeInterval(15)
                repeat {
                    let frame = app.frame
                    if (frame.width > frame.height) == orientation.isLandscape,
                       field.isHittable, button.isHittable, focused.exists, keyboard.exists,
                       (keyboard.frame.width > 0 && keyboard.frame.height > 0),
                       max(field.frame.maxY, button.frame.maxY) <= keyboard.frame.minY + 1 {
                        expectValue(value, in: field)
                        return
                    }
                    Thread.sleep(forTimeInterval: 0.3)
                } while Date() < limit
                XCTFail("回転後に入力欄、操作ボタンとキーボードを一緒に表示できません")
            }
            defer { XCUIDevice.shared.orientation = .portrait }

            func matchesScheme(dark: Bool) -> Bool {
                guard let image = field.screenshot().image.cgImage else { return false }
                let width = image.width, height = image.height
                guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                    bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
                      let rgb = context.data?.assumingMemoryBound(to: UInt8.self) else { return false }
                context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
                return withExtendedLifetime(context) {
                    // 枠と青いカーソルを除き、入力済みの「1」と背景が両方切り替わるのを待つ。
                    var paper = 0, ink = 0
                    for y in (height / 4)..<(height * 3 / 4) {
                        for x in (width / 50)..<(width * 49 / 50) {
                            let i = 4 * (y * width + x)
                            let light = min(rgb[i], rgb[i + 1], rgb[i + 2]) > 185
                            let dim = max(rgb[i], rgb[i + 1], rgb[i + 2]) < 90
                            if dark ? dim : light { paper += 1 }
                            if dark ? light : dim { ink += 1 }
                        }
                    }
                    return paper > width * height / 3 && ink >= 10
                }
            }

            focusField()
            field.typeText("1")
            expectValue("1", in: field)
            let run = try XCTUnwrap(env["OXIDE_TEST_RUN"])
            for dark in [true, false] {
                let scheme = dark ? "dark" : "light"
                let ready = FileManager.default.temporaryDirectory.appendingPathComponent("\(run)-\(scheme)")
                print("OXIDE_APPEARANCE", scheme)
                fflush(stdout)
                let limit = Date().addingTimeInterval(60)
                while !FileManager.default.fileExists(atPath: ready.path) {
                    guard Date() < limit else {
                        XCTFail("シミュレーターの配色変更が完了しません \(scheme)")
                        return
                    }
                    Thread.sleep(forTimeInterval: 0.2)
                }
                print("OXIDE_APPLIED", scheme)
                while !matchesScheme(dark: dark) {
                    guard Date() < limit else {
                        XCTFail("入力中の文字と背景に端末の配色が反映されません")
                        return
                    }
                    Thread.sleep(forTimeInterval: 0.4)
                }
                XCTAssertTrue(focused.waitForExistence(timeout: 5), app.debugDescription)
                XCTAssertEqual(field.value as? String, "1")
            }
            rotate(.landscapeLeft, value: "1", action: "追加")
            field.typeText("3")
            rotate(.portrait, value: "13", action: "追加")
            find("追加").tap()
            find("13")
            find("13を編集").tap()
            find("保存")
            rotate(.landscapeRight, value: "13", action: "保存")
            appendAfterEdit("2")
            rotate(.portrait, value: "132", action: "保存")
            find("保存").tap()
            find("132")
            find("132を削除").tap()
            find("タスクはまだありません")

            focusField()
            var title = ""
            for digit in "314159" {
                field.typeText(String(digit))
                title.append(digit)
                expectValue(title, in: field)
            }
            submit()
            find(title)
            find(title + "を編集").tap()
            find("保存")
            expectValue(title, in: field)
            appendAfterEdit("2")
            title += "2"
            expectValue(title, in: field)
            submit()
            find(title)
            find(title + "を完了").tap()
            find("残り 0 件")
            find("未完了").tap()
            find("未完了のタスクはありません")
            XCTAssertTrue(find("未完了").isSelected)
            find("完了").tap()
            find(title)
            XCTAssertTrue(find("完了").isSelected)

            app.terminate()
            try launch()
            find("マイタスク", timeout: 120)
            find(title)
            find("残り 0 件")
            find(title + "を削除").tap()
            find("タスクはまだありません")
            find("元に戻す").tap()
            find(title)
            find(title + "を削除").tap()
            find("タスクはまだありません")

            // 追加表示された最後の行の操作が、先頭の行に届かないことも確認する。
            let tasks = (1001...1011).map { String($0) } + [
                "Buy train tickets", "Check the weather", "Pick up a map", "Pack a raincoat",
                "Send a postcard", "Reserve a table", "Visit the museum", "Charge the camera",
                "Water the plants", "Pack a lunch"
            ]
            for (index, task) in tasks.enumerated() {
                focusField()
                field.typeText(task)
                expectValue(task, in: field)
                if index == 0 { XCTAssertEqual(field.label, "新しいタスク") }
                submit()
                find("残り \(index + 1) 件")
                find(task + "を完了")
            }
            find("Charge the cameraを完了").tap()
            find("残り 20 件")
            attachScreenshot()
            find("Charge the cameraを完了").tap()
            find("残り 21 件")
            let list = app.scrollViews.firstMatch
            XCTAssertTrue(list.waitForExistence(timeout: 10), app.debugDescription)
            let last = app.descendants(matching: .any).matching(
                NSPredicate(format: "label == %@", "1001を完了")
            ).firstMatch
            for _ in 0..<10 {
                if last.exists && last.isHittable { break }
                list.swipeUp()
            }
            XCTAssertTrue(last.exists && last.isHittable, app.debugDescription)
            last.tap()
            find("残り 20 件")
            find("完了").tap()
            find("1001")
            find("すべて").tap()
            for task in tasks.reversed() {
                find(task + "を削除").tap()
            }
            find("タスクはまだありません")
        case "catima":
            find("最初のカードを追加", timeout: 120)
            find("＋ カードを追加")
            // 一覧内と画面下部の両方の入口を試す。
            tapWhenReady(expoGo ? "最初のカードを追加" : "＋ カードを追加", checkTitle: true)
            find("カードを追加")
            if !expoGo { find("PDFから読取") }
            let fields = [
                (["店名", "店名 店名またはカード名"], "Bookshop"),
                (["会員番号", "会員番号 例 0012-AB"], "000314159"),
                (["メモ", "メモ メモを入力"], "246\n\n810"),
            ]
            // 検索欄も「店名」で始まる。入力例の有無に合わせて名前全体を照合する。
            func editorField(_ labels: [String]) -> XCUIElement {
                let field = app.textViews.matching(NSPredicate(format: "label IN %@", labels)).firstMatch
                XCTAssertTrue(field.waitForExistence(timeout: 15), app.debugDescription)
                return field
            }
            for (labels, value) in fields {
                let field = editorField(labels)
                field.tap()
                // 直前の入力欄にフォーカスが残っている間は次の文字を送らない。
                let focus = NSPredicate(format: "label IN %@ AND hasKeyboardFocus == 1", labels)
                let focused = app.textViews.matching(focus).firstMatch
                if !focused.waitForExistence(timeout: 10) {
                    field.tap()
                    XCTAssertTrue(focused.waitForExistence(timeout: 10))
                }
                field.typeText(value)
                expectValue(value, in: field)
            }
            find("バーコード形式    なし  ›").tap()
            find("QRコード").tap()
            for (labels, value) in fields {
                XCTAssertEqual(editorField(labels).value as? String, value)
            }
            find("保存").tap()
            find("000314159")
            find("お気に入りに追加").tap()
            find("お気に入りから外す")
            app.terminate()
            try launch()
            tapWhenReady("★ Bookshop", timeout: 120)
            copyText(startingWith: "246")
            tapWhenReady("QRコード を表示")
            let barcode = find("提示用バーコード")
            find("000314159")
            attachScreenshot()
            tapWhenReady("閉じる")
            XCTAssertTrue(barcode.wait(for: \.exists, toEqual: false, timeout: 15), app.debugDescription)
            func deleteCard() {
                tapWhenReady("削除")
                find("カードを削除")
                tapWhenReady("削除する")
                find("最初のカードを追加")
            }
            deleteCard()
            if !expoGo {
                let path = try XCTUnwrap(env["OXIDE_TEST_CSV"])
                XCTAssertFalse(path.isEmpty)
                app.terminate()
                app.open(URL(fileURLWithPath: path))
                find("カード8件・グループ3件", timeout: 90)
                attachScreenshot()
                tapWhenReady("戻る")
                find("最初のカードを追加")

                let retry = try XCTUnwrap(env["OXIDE_RETRY_CSV"])
                XCTAssertFalse(retry.isEmpty)
                app.open(URL(fileURLWithPath: retry))
                find("カード1件・グループ0件", timeout: 90)
                find("000618")
                tapWhenReady("取り込む")
                find("1件のカードを追加しました")
                app.terminate()
                try launch()
                tapWhenReady("港の書店", timeout: 120)
                find("000618")
                deleteCard()
            }
        default:
            XCTFail("Unknown example")
        }

        attachScreenshot()
    }
}
