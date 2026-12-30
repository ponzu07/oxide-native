# v0.2.10の確認項目

[v0.2.9の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.9)

## メモを編集する

- [x] [入力欄の移動と複数行の編集](scripts/fixtures/notes.test.js)
- [x] [画面キーボードでの改行と再起動後の追記](docs/assets/notes.mp4)
- [x] 空行を含む7行のメモを再起動後に復元して追記
- [x] [新しいメモの`npm test`で空行の復元を確認](packages/oxide-native/scripts/template/notes.rs)

## 入力中に保存する

- [x] [下書き保存の有無と保存失敗後の再試行](packages/oxide-native/test/session.test.js)
- [x] 既存の保存処理で下書き更新時の書き込みを省くこと
- [x] [画面を作り直すときに保存先を読めない場合の本文の維持と追記](scripts/fixtures/notes.test.js)
- [x] [保存失敗が続いた後の復帰時に最新の警告を1件だけ表示](packages/oxide-native/test/storage-alert.test.js)

## 編集と再読み込み

- [x] [Node.jsの対応状況とアプリの大きさによる変換方法の選択](packages/oxide-native/test/convert.test.js)
- [x] カウンター、ToDo、Catimaの生成結果の一致
- [x] AndroidとiOSへの更新通知とコンパイル失敗後の再編集

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
