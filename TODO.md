# v0.2.14の確認項目

[v0.2.13の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.13)

## 画面に合わせた表示

- [x] [画像の名前と読み込み](packages/oxide-native/test/fabric.test.js)
- [x] [配色変更、ウィンドウの幅と文字倍率](crates/oxide-native/src/tests.rs)
- [x] [通知、削除の確認とキーボードを表示したままの入力](examples/todo/test/converted.test.js)
- [x] [保存先の変更中に復元や画像取得が止まったときの編集と保存](examples/todo/test/converted.test.js)
- [x] [通知の再接続と解除に失敗した後の下書き](scripts/fixtures/messages.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
