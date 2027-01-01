# v0.2.21の確認項目

[v0.2.20の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.20)

## キーボードと入力

- [x] [数字、小数、電話、メールとURLの入力](packages/oxide-native/test/fabric.test.js)
- [x] [キーボードを変えた後の入力上限と次の欄への移動](crates/oxide-native/src/tests.rs)

## Catimaの再読み込み

- [x] [保存済みカード、編集中の番号と写真の保持](apps/catima/test/app.test.js)

## 会員証の読み上げ

- [x] [カードの詳細とコード提示で店名を見出しに指定](apps/catima/test/app.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
