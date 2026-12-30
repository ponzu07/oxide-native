# v0.2.11の確認項目

[v0.2.10の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.10)

## 文章を表示する

- [x] [見出しの行数と読み取り画面](scripts/fixtures/notes.test.js)
- [x] Android16での170文字の見出しの2行表示
- [x] Android16で本文の一部をコピーして入力欄に貼り付け
- [x] iOSのExpo Goと通常版で20行のメモをコピーし、貼り付けと再起動後の全文を照合

## Catimaのメモ

- [x] [空行と絵文字を含むCSVとZIPの復元](apps/catima/test/app.test.js)
- [x] Android16で複数行のメモを編集して再起動

## 試用APK

- [x] [日本語のディレクトリ名、既存ファイルの保護と失敗時の後片付け](containers/apk.test.mjs)
- [x] 通常のビルドからオフラインで作ったAPKへの上書きと番号の再編集

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
