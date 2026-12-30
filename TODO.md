# v0.2.12の確認項目

[v0.2.11の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.11)

## 入力欄の使い回し

- [x] [1つの部品を使った会員番号と商品コードの入力](scripts/fixtures/identifiers.rs)
- [x] [入力と決定キーの宛先、複数の部品を組み合わせたときの操作](crates/oxide-native/src/tests.rs)
- [x] [AndroidとiOS向けの変換後の入力値と消去ボタン](scripts/fixtures/identifiers.test.js)

## 会員証のメモ

- [x] [取り込み直後と再起動後の選択範囲](apps/catima/test/app.test.js)
- [x] [Android16での長押し、コピー、貼り付けと変更の破棄](apps/catima/test/android.mjs)

## iPhoneでの長文

- [x] [保存済みの本文を表示した直後の入力とスクロール](packages/oxide-native/test/fabric.test.js)

## 動的な一覧

- [ ] 先頭に行を挿入したときのカーソルと入力先の維持

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
