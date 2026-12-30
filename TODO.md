# v0.2.8の確認項目

[v0.2.7の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.7)

## カード入力

- [x] [入力例と読み上げ名の個別指定、入力先の変更](packages/oxide-native/test/fabric.test.js)
- [x] [iOSでの空欄と入力済みの欄の読み上げ名](packages/oxide-native/test/fabric.test.js)
- [x] [入力例のコントラスト、先頭が0の会員番号とメモの確定](scripts/fixtures/form.test.js)
- [x] 最後の1文字とプレビューの同時操作、編集画面への復帰

## ひな形

- [x] [カード入力フォームの作成](packages/oxide-native/test/init.test.js)
- [x] [Androidのソフトキーボードによる入力と再編集](docs/assets/card-form.mp4)
- [x] Expo Goでの再読み込み後の入力内容の維持
- [x] カウンターとフォームの新規作成直後のテスト、変更の検出と復元
- [x] [npmとRustの版違いの案内と再ビルド](packages/oxide-native/test/doctor.test.js)

## 長い一覧

- [x] Android16での1,000件目の表示、絞り込み、再起動後の復元とメモリの計測
- [x] [タスクの絞り込み後の最終ページと保存対象](examples/todo/test/converted.test.js)
- [x] [Androidでの101件目の削除、取り消し、ページをまたぐ入力と復元](examples/todo/test/input/InputTest.java)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
