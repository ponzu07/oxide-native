# ![oxide-native - RustでAndroidのUIを作る](docs/assets/header.webp)

[English](README.md) | **日本語**

oxide-nativeでは、AndroidとiOSの画面と入力処理をRustで書けます。コードを保存するとExpo Goで動作中のアプリに変更が反映されます。同じRustコードから両OS向けのリリース版も作れます。画面の描画にはReact NativeのFabricを使い、Reactコンポーネントを書く必要はありません。

[導入する](#expoアプリに導入する) | [iOS](#iosで動かす) | [Android](#カウンターを動かす) | [ToDo](#todoアプリを動かす) | [両アプリのデモを見る(25秒、MP4)](docs/assets/demo.mp4?raw=true) | [開発に参加する](CONTRIBUTING.md)

[![3回タップしてカウントを3にした後、Rustで文字サイズを48から96に変更すると、3のまま数字が大きくなります。](docs/assets/hot-reload.gif)](docs/assets/demo.mp4?raw=true)

*Android 16エミュレーターで録画し、ビルドの待ち時間を省いています。*

## 仕組み

[カウンターのソース全文](examples/counter/src/lib.rs)のうち、画面を定義する部分です。

```rust
fn view(s: &State) -> View<Msg> {
    col([
        text(s.count).size(48.0),
        row([button("-", Msg::Sub), button("+", Msg::Add)]).gap(12.0),
    ])
    .padding(24.0)
}
```

- **Expo Go**では、CLIがRustをWebAssemblyにコンパイルし、BinaryenでJavaScriptに変換します。ホットリロード時には、新しいコードで読み込める限り、変更前の状態を引き継ぎます。
- **リリース版**では、C++のTurboModuleからコンパイル済みのRustライブラリを呼び出します。

どちらも共通のJavaScriptから画面の変更をFabricに伝えます。レイアウトはYogaが担当します。

**実験的なプロジェクトです。** Expo SDK 58とReact Native 0.88.2を使い、Fabricの内部APIに依存しています。テスト環境はAndroid 16エミュレーターとiOSシミュレーターです。実機は未確認です。

## iOSで動かす

MacにXcode、iPhoneシミュレーター、CocoaPods、Node.js、rustupを用意します。サンプルの対象はiOS 16.4以降です。Intel Macでは下記の`aarch64-apple-ios-sim`を`x86_64-apple-ios`に置き換えます。

```sh
git clone https://github.com/ponzu07/oxide-native.git
cd oxide-native
npm ci
rustup target add wasm32-unknown-unknown aarch64-apple-ios-sim aarch64-apple-ios
npm start -- --ios
```

カウンターがExpo Goで開きます。Ctrl+CでMetroを止め、`npm run todo -- --ios`でToDoアプリに切り替えられます。シミュレーターでリリース版を試すには、`npm run ios`または`npm run ios:todo`を実行します。ExpoプラグインがXcodeにRustのビルド処理を追加し、CocoaPodsがネイティブモジュールを組み込みます。

[iOSの検証結果](https://github.com/ponzu07/oxide-native/actions/workflows/ios.yml) | [UIテストの手順](CONTRIBUTING.md#exercise-the-ios-apps)

## Expoアプリに導入する

AndroidとiOSのどちらも[npm](https://www.npmjs.com/package/oxide-native)と[crates.io](https://crates.io/crates/oxide-native)で同じバージョンを使います。Expo SDK 58とReact Native 0.88.2を使うアプリの`package.json`があるディレクトリで実行してください。すでにRustライブラリがある場合は`cargo init`を省略します。

```sh
npm install --save-exact oxide-native@0.2.0
rustup target add wasm32-unknown-unknown
cargo init --lib --edition 2024
cargo add oxide-native@=0.2.0
cargo add serde --features derive
```

1. `Cargo.toml`の`[lib]`に`crate-type = ["cdylib", "staticlib"]`を設定します。カウンターを試すには、[サンプルのlib.rsとtests.rs](examples/counter/src)をアプリの`src/`にコピーします。
2. [app.json](examples/counter/app.json)の`expo.plugins`に`"oxide-native"`を追加します。`package.json`の`main`を`index.js`にし、[カウンターの起動処理](examples/counter/index.js)と同じ方法でRustアプリを登録します。
3. `npx oxide-native start --ios`または`npx oxide-native start --android`でビルドしてExpo Goを起動します。`generated/app.mjs`の生成だけなら`npx oxide-native build`を実行します。

リリース版を作る場合は、Macで[iOS用のターゲット](#iosで動かす)を追加します。Androidでは`rustup target add aarch64-linux-android x86_64-linux-android`を実行します。ネイティブプロジェクトを生成済みの場合は、`npx expo prebuild --platform ios`または`npx expo prebuild --platform android`を再実行してプラグインを反映します。

[RustのAPIリファレンス](https://docs.rs/oxide-native/) | [コンテナでサンプルを動かす手順](#カウンターを動かす)

## カウンターを動かす

PodmanとKVMが使えるx86_64 Linux環境で実行します。RustとJavaScriptの両パッケージを同じコミットから取得するため、リポジトリ全体をクローンします。SDK、エミュレーター、ビルドツールはコンテナとボリュームに置きます。[テストだけならKVMは不要です](CONTRIBUTING.md#run-the-checks)。

```sh
git clone https://github.com/ponzu07/oxide-native.git
cd oxide-native
podman build -t localhost/oxide-native-dev containers
podman run --rm --init -it --name oxide-native-dev --cpus=3 --device=/dev/kvm \
  --security-opt label=disable -v "$PWD:/work" -v "$PWD/.git:/work/.git:ro" \
  -v oxide-native-sdk:/opt/android-sdk-linux -v oxide-native-gradle:/root/.gradle \
  -v oxide-native-cargo:/root/.cargo/registry -v oxide-native-avd:/root/.android \
  localhost/oxide-native-dev nice -n 10 bash
```

コンテナ内で依存パッケージをインストールし、画面を表示せずにエミュレーターを起動します。初回は数GBのダウンロードが発生します。

```sh
npm ci
sdkmanager emulator 'system-images;android-36;google_apis;x86_64' \
  'ndk;27.1.12297006' 'platforms;android-37.0' 'build-tools;37.0.0' 'cmake;3.22.1'
node containers/emulator.mjs
export EXPO_NO_DEV_MENU=1
npm start -- --localhost --android --port 8081 --max-workers 1
```

Metroのログに`Android Bundled`と表示されたら、ホスト側の別のターミナルで次の2行を実行します。カウンターの+ボタンをタップし、画面を`counter.png`に保存します。

```sh
podman exec oxide-native-dev adb -e shell input tap 320 660
podman exec oxide-native-dev adb -e exec-out screencap -p > counter.png
```

[カウンターの画面](examples/counter/src/lib.rs)で`48.0`を`96.0`に変更して保存します。再ビルドが終わったら、上の2行目だけをもう一度実行してください。カウントは1のまま、数字が大きくなります。

## ToDoアプリを動かす

[Androidの画面](docs/assets/tasks.png) | [Rustのソース](examples/todo/src/lib.rs) | [SQLiteへの保存処理](examples/todo/index.js)

[カウンターと同じコンテナ](#カウンターを動かす)でCtrl+Cを押してMetroを止め、次のコマンドを実行します。

```sh
npm run todo -- --localhost --android --port 8081 --max-workers 1
```

タスクの入力と編集、一覧のスクロール、完了状態での絞り込み、直前の削除の取り消しを試せます。タスク名と完了状態はアプリを再起動しても残ります。ホットリロードでは下書き、絞り込み、直前に削除したタスクも引き継ぎます。

両サンプルをターミナルから操作するには、[エミュレーターでのテスト手順](CONTRIBUTING.md#exercise-the-android-apps)を参照してください。

## リリース版をビルドする

コンテナ内でCtrl+Cを押してMetroを止めます。カウンターは`npm run android`、ToDoアプリは`npm run android:todo`でビルドします。どちらのAPKにもarm64とx86_64用のライブラリが入り、サンプルのデバッグ用鍵で署名されます。

以前のプラグインでAndroidプロジェクトを生成済みの場合は、再ビルドの前に該当するサンプルのディレクトリで`npx expo prebuild --platform android --no-clean --no-install`を実行してください。

## 参考にしたプロジェクト

[blood-native](https://github.com/erkamyaman/blood-native)と[ng-native](https://github.com/coralogix/ng-native)はFabricを直接操作する方法を、[craby](https://github.com/leegeunhyeok/craby)はC++を介してRustとReact Nativeをつなぐ方法を示しています。

## ライセンス

Copyright 2026 handakun. [MIT](LICENSE-MIT)または[Apache-2.0](LICENSE-APACHE)を選べます。
