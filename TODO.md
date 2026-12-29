# v0.2.4の確認項目

[v0.2.3の確認結果](https://github.com/ponzu07/oxide-native/blob/v0.2.3/TODO.md)

## 1. タップと入力の取りこぼし

- [x] 追加や保存を押してから離すまでに届いた下書きの反映
- [x] 操作の取り消し、別の指、遅れて届く終了通知の区別
- [x] [Androidの日本語入力](CONTRIBUTING.md#exercise-the-android-apps)での旧版との比較
- [x] v0.2.3のToDoを上書き更新した後の復元と編集
- [x] Android17の実機での日本語変換とフォーカスの維持

## 2. 一覧の操作と読み上げ

- [x] 編集と削除の対象、完了状態、選択した絞り込みの読み上げ情報
- [x] [完了切り替え時の転送量と新規作成数の計測](CONTRIBUTING.md#run-the-checks)
- [x] Androidでのボタンの無効化と操作再開
- [x] 完了状態の切り替えと絞り込み後のキーボードフォーカスの維持
- [x] 日本語のTalkBackでの読み上げ文とフォーカス移動
- [x] [iOSのExpo Goとリリース版](CONTRIBUTING.md#exercise-the-ios-apps)でのToDoの操作と復元
- [ ] 実機でのTalkBackとVoiceOverの音声確認、VoiceOverのフォーカス移動

## 3. 既存アプリと配布物

- [x] v0.2.3のサンプルを変更せずに動作確認
- [x] v0.2.3のJavaScriptとv0.2.4のRustでの数字と文字サイズの同時更新
- [x] v0.2.3とv0.2.4での[Catima](apps/catima/)の保存と復元
- [x] カウンター、ToDo、CatimaのiOS向けRustライブラリの検査
- [x] AndroidのExpo Goとリリース版での入力、絞り込み、削除と復元
- [x] [配布物](docs/PUBLISHING.md)からToDoとCatimaへの導入
