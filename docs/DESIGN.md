# oxide-nativeの設計

Rustが状態と画面を管理し、JavaScriptが変更をReact NativeのFabricへ渡します。要素の配置にはYogaを使います。

| | Expo Go | AndroidとiOSのリリース版 |
| --- | --- | --- |
| Rustの実行 | WebAssemblyをBinaryenでJavaScriptへ変換 | 静的ライブラリをアプリにリンク |
| 呼び出し | [変換した関数](../packages/oxide-native/src/converted.js) | [C++のTurboModule](../packages/oxide-native/android/OxideNative.cpp) |
| ビルド | [CLI](../packages/oxide-native/scripts/cli.js) | [Android](../packages/oxide-native/android/CMakeLists.txt) / [iOS](../packages/oxide-native/scripts/ios.js) |

## 描画と操作

1. [Rustの画面定義](../crates/oxide-native/src/view.rs)は要素を深さ優先で並べ、1から始まる番号を割り当てます。
2. [描画処理](../packages/oxide-native/src/fabric.js)は番号と端末の要素を対応付けます。文字列や入力値だけが変わったときは、対象からルートまでを複製し、まとめて反映します。
3. [Rustの状態管理](../crates/oxide-native/src/runtime.rs)がタップの成立を判定します。入力欄では変換中の文字を保つため、端末が送った文字とRust側の結果が異なるときだけ書き戻します。

Rustから返された描画命令は、次にRustを呼ぶ前に読み切ります。変換したJavaScriptではメモリの拡張で以前のバッファが使えなくなるためです。

同じ親の中で同じ案内文の入力欄が増減すると、変更前後で値が一意に一致する欄だけが入力位置を引き継ぎます。見分けられない欄は作り直し、古い通知による上書きを防ぎます。

## 保存と再読み込み

[ToDo](../examples/todo/src/lib.rs)はタスク名と完了状態を[端末に保存](../examples/todo/index.js)します。下書きや絞り込みは開発時の再読み込みだけで引き継ぎます。

[起動処理](../packages/oxide-native/src/session.js)は復元した状態を保存前の比較に使います。端末のデータを読み込めなかった場合は、初期状態で上書きしないよう保存を停止します。書き込みに失敗した場合は次の操作で再試行します。

## 対応範囲

[カウンター](../examples/counter/src/lib.rs)とToDoで公開APIを確認します。[Catima移植版](../apps/catima/)は写真、バーコード、ファイルの取り込みを扱うため、描画処理と状態の読み書きに内部APIも使っています。動作環境とビルド手順は[README](../README.ja.md)を参照してください。
