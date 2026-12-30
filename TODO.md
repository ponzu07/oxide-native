# v0.2.9の確認項目

[v0.2.8の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.8)

## 戻る操作

- [x] [ToDoでの編集と絞り込みの取り消し](examples/todo/test/converted.test.js)
- [x] [カード入力フォームの再編集](scripts/fixtures/form.test.js)
- [x] 以前の画面に届いた戻る操作とOSの標準動作
- [x] 旧版からの上書き後のタスク復元と日本語入力

## 画面の再作成と開発中の再読み込み

- [x] [同じ保存先の更新と削除、前の画面の入力とタップ](examples/todo/test/converted.test.js)
- [x] [読み込めない間の下書きの維持と復旧後の保存再開](packages/oxide-native/test/session.test.js)
- [x] 保存待ちのまま画面の型を変えたときの一覧の復元と取り消し
- [x] [保存先を読めないときのアプリ復帰後の警告](packages/oxide-native/test/storage-alert.test.js)

## 会員証

- [x] [新規カードの初期残高、確定キーでのグループ追加](apps/catima/test/app.test.js)
- [x] Android16で9つの入力欄の移動とQRコードの提示
- [x] [半角カナ、ひらがなと濁点を分けて入力したメモの検索](apps/catima/src/wallet.rs)
- [x] [英字入りの会員番号とバーコードの検索、先頭の0の維持](apps/catima/test/app.test.js)
- [x] [カード編集中の画面の再作成、写真の引き継ぎと選択の中止](apps/catima/test/app.test.js)

## Podman

- [x] [日本語と空白がある保存先、既存ファイルの保護と接続先の指定](containers/expo.test.mjs)
- [x] 旧版のアプリでのオフラインビルドと診断

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
