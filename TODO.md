# v0.2.23の確認項目

[v0.2.22の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.22)

## 保存の再試行

- [x] [アプリ復帰時の再保存と警告](packages/oxide-native/test/foreground.test.js)
- [x] [変換と書き込みの失敗後に確定した内容だけを再保存](packages/oxide-native/test/queued.test.js)
- [x] [開発中の再読み込みと画面の再作成](scripts/fixtures/messages.test.js)
- [x] [ToDoの再起動後の復元](examples/todo/test/input/InputTest.java)
- [x] [タップを取り消した後も確定分だけを保存](examples/todo/test/converted.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
