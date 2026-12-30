# v0.2.7の確認項目

[v0.2.6の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.6)

## 一覧の追加表示

- [x] [先頭のタスクと追加した行の操作](examples/todo/test/converted.test.js)
- [x] [連続スクロール後の21件目の表示](examples/todo/test/input/InputTest.java)
- [x] 入力中の日本語と追加表示後のフォーカス
- [x] [iOSの連続入力、確定と21件目までの表示](scripts/ios/SmokeTests.swift)
- [x] [Androidでタッチ探索の開始後に完了状態を切り替えたときの読み上げフォーカス](examples/todo/test/input/InputTest.java)
- [x] タスクを編集、絞り込み、削除したときの再表示
- [x] [1,000件を20件ずつ表示したときの描画量](examples/todo/bench.js)

## 更新と保存

- [x] v0.2.6と配布候補のnpmとRustを組み合わせたときの一覧操作
- [x] Android16での上書き更新とSQLiteの書き込み失敗からの復帰
- [x] 16KBページのAndroid16とAndroid17での上書き後の入力と保存
- [x] [Android7での保存失敗後の画面再作成と再起動](examples/todo/test/input/InputTest.java)

## 画面の再作成

- [x] [日本語の下書きと絞り込み、閉じた画面の通知](examples/todo/test/converted.test.js)
- [x] [保存失敗後の更新や削除の保護と復旧後の再試行](packages/oxide-native/test/session.test.js)
- [x] [Android7とAndroid16での日本語入力、絞り込みと保存の復旧](examples/todo/test/input/InputTest.java)

## 編集と再読み込み

- [x] [コメントだけの保存と編集の取り消し](packages/oxide-native/test/cli.test.js)
- [x] 生成物の削除と変換失敗からの復旧
- [x] Linuxで起動元の終了後に同じポートでMetroを再起動

## 仮想端末の起動

- [x] [システム画面の応答停止、再起動の対象と回数](examples/counter/test/android.test.js)
- [x] Android16で再起動した直後の設定画面とホーム画面の操作
- [x] 3CPUでのAndroid16の初期起動と[別のコンテナからのExpo Goの操作](README.ja.md#新しいアプリを作る)
- [x] コンテナを作り直した後のオフラインビルドと両OSの更新通知

## iOSでの書類の受け取り

- [x] [書類の取り込み直前に画面を閉じたときのコピーの削除](apps/catima/test/device.test.js)
- [x] CSVをキャンセルした後の取り込みと先頭が0の会員番号の復元
- [x] [起動時の重複通知と元の書類の保護](apps/catima/modules/catima-scanner/test/CardInboxTests.swift)
- [x] [再圧縮した写真の取り込みと1画素の違い](apps/catima/test/device.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
