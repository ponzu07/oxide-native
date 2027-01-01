# v0.2.20の確認項目

[v0.2.19の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.19)

## 入力と貼り付けの上限

- [x] [入力上限を切り替えた後の既存の値と削除](packages/oxide-native/test/fabric.test.js)
- [x] [番号のロックと解除、名前とメモへの移動](scripts/fixtures/locked.test.js)

## iOSのキーボード

- [x] [変換中の表示領域と下書き、再読み込み、閉じた後の通知](examples/todo/test/converted.test.js)
- [x] [Catimaの横向き検索と操作欄の復元](apps/catima/test/registration.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
