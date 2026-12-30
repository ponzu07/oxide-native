# v0.2.6の確認項目

[v0.2.5の変更と配布物](https://github.com/ponzu07/oxide-native/releases/tag/v0.2.5)

## 新しいアプリ

- [x] [新しいディレクトリと空のディレクトリへの作成](packages/oxide-native/test/init.test.js)、既存ファイルの保護
- [x] 日本語を含むアプリ名、npmとRustの版の一致
- [x] [カウンターの操作](scripts/fixtures/starter.test.js)とAndroid、iOS向けプロジェクトの再生成
- [x] Android16のExpo Goとリリース版での操作、再読み込み後のカウントの維持

## 開発中の再読み込み

- [x] [初回コンパイル中の編集、削除とエラーの修正](packages/oxide-native/test/cli.test.js)
- [x] ビルド中に新しい埋め込みファイルを差し替えたときの起動と再読み込み
- [x] ファイル監視の上限に達したときの追加、更新と削除
- [x] Expoの監視枠不足からの起動とRust、JavaScriptの変更の反映
- [x] Rustに埋め込んだ画像と別ディレクトリのモジュールの差し替え

## Catima

- [x] [同じ写真の選び直しと、容量不足後の再試行](apps/catima/test/app.test.js)

## 継続して確認する項目

- [ ] 実機でのTalkBackとVoiceOverの音声、VoiceOverのフォーカス移動
