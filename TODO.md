# v0.2.5の確認項目

[v0.2.4の確認結果](https://github.com/ponzu07/oxide-native/blob/v0.2.4/TODO.md)

## 1. 保存の再試行

- [x] JSONへの変換や書き込みに失敗したまま画面を作り直したときの[タスクの維持](examples/todo/test/converted.test.js)
- [x] 書き込み直後の例外と取り消し、二重書き込みの防止
- [x] 以前の画面からの通知の無視、保存先を切り替えた後のデータの分離
- [ ] [AndroidのSQLiteへの書き込み失敗](CONTRIBUTING.md#exercise-the-android-apps)と復旧後の再起動

## 2. Catima

- [x] 保存ボタンを押している間に届いた店名と会員番号の反映
- [x] お気に入り、絞り込みと編集中のタブの読み上げ情報
- [x] 公開版v0.2.4と配布候補での[会員証の登録、提示と復元](apps/catima/test/app.test.js)
- [ ] Androidでの写真やバーコードの取り込み、バックアップからの復元

## 3. 互換性と導入

- [x] [配布物](docs/PUBLISHING.md)からのToDoとCatimaの新規導入
- [x] v0.2.4のToDoでnpmとRustを片方ずつ更新したときの操作と保存
- [ ] v0.2.4のToDoを上書き更新した後の復元と編集
- [ ] iOSのExpo Goとリリース版でのToDoとCatimaの操作
- [ ] 実機でのTalkBackとVoiceOverの音声確認、VoiceOverのフォーカス移動
