# ![oxide-native - RustでAndroidとiOSのUIを作る](docs/assets/header.webp)

[English](README.md) | **日本語**

oxide-nativeでは、AndroidとiOSの画面と入力処理をRustで書けます。コードを保存するとExpo Goで動作中のアプリに変更が反映されます。同じRustコードから両OS向けのリリース版も作れます。画面の描画にはReact NativeのFabricを使い、Reactコンポーネントを書く必要はありません。

[新規作成](#新しいアプリを作る) | [導入する](#expoアプリに導入する) | [iOS](#iosで動かす) | [Android](#カウンターを動かす) | [ToDo](#todoアプリを動かす) | [Catima移植版](apps/catima/) | [カウンターとToDoのデモ(25秒、MP4)](docs/assets/demo.mp4?raw=true) | [開発に参加する](CONTRIBUTING.md)

[![3回タップしてカウントを3にした後、Rustで文字サイズを48から96に変更すると、3のまま数字が大きくなります。](docs/assets/hot-reload.gif)](docs/assets/demo.mp4?raw=true)

*Android16エミュレーターで録画し、ビルドの待ち時間を省いています。*

## 新しいアプリを作る

Node.js、npm、rustupが使える環境で実行します。新しいディレクトリか空のディレクトリにカウンターを作成します。

```sh
npx oxide-native@0.2.13 init my-app
cd my-app
npm install
rustup target add wasm32-unknown-unknown
npm start
```

QRコードをExpo Goで開きます。+ボタンを押してから`src/lib.rs`の文字サイズを変更して保存すると、カウントを保ったまま数字の大きさが変わります。

最初のコマンドに`--app-id jp.example.notes`を付けると、AndroidとiOSに同じ識別子を設定できます。同名のアプリを1台で試すときは別々の識別子を使います。省略時は配布前に`app.json`の識別子を変更してください。

作成したディレクトリで`npm test`を実行すると、端末を起動せずに`src/lib.rs`の処理をテストできます。

最初のコマンドの末尾にオプションを付けると、別のアプリを作れます。

| オプション | ひな形 | 試せる操作 |
| --- | --- | --- |
| `--template form` | [カード入力](packages/oxide-native/scripts/template/form.rs) | 「次へ」でカード名から番号、メモへ移動し、決定キーでプレビューを開く |
| `--template notes` | [メモ](packages/oxide-native/scripts/template/notes.rs) | 複数行の本文を入力し、[端末に自動保存](packages/oxide-native/scripts/template/notes.js)した続きを再起動後に書く |

Androidのデモ(MP4) | [カード入力と再編集(19秒)](docs/assets/card-form.mp4?raw=true) | [メモの保存、再起動と追記(21秒)](docs/assets/notes.mp4?raw=true)

<details>
<summary>Podmanで作成してExpo Goで開く(x86_64 Linux)</summary>

GitHubから取得したリポジトリのルートで実行します。RustとNode.jsはコンテナ内で動きます。初回は開発用イメージを作り、アプリをビルドしてテストします。

```sh
containers/expo init ../my-app
containers/expo start ../my-app 192.168.1.20
```

最初のコマンドに`--template form`を付けるとカード入力、`--template notes`を付けるとメモを作れます。`--app-id`も指定できます。PCとスマートフォンを信頼できる同じネットワークにつなぎ、`192.168.1.20`をPCのIPv4アドレスに変えてください。Expo GoでQRコードを開き、`../my-app/src/lib.rs`を編集します。Ctrl+Cで終了し、次回は2行目だけで起動できます。

8081番を使っている場合は、起動コマンドの末尾に`--port 8082`を付けます。

`containers/expo test ../my-app`で通信せずにビルドとテストをやり直せます。依存パッケージの導入を中断したときや保存先を移した後は、`containers/expo install ../my-app`で準備し直せます。

</details>

<details>
<summary>PodmanでAndroidの試用APKを作る(x86_64 Linux)</summary>

ひな形から作成し、依存パッケージを導入したアプリが対象です。リポジトリのルートで実行します。KVMは不要です。

```sh
containers/apk ../my-app ../my-app.apk
```

初回はAndroid SDKなどをダウンロードします。同じ場所で依存関係を変えずに作り直すときは、出力先を変えて`containers/apk ../my-app ../next.apk --offline`を実行できます。

元のアプリは読み取り専用で開きます。`android/`があるアプリや既存の出力先は指定できません。APKはarm64とx86_64に対応し、ひな形のデバッグ用鍵で署名されます。ストアへの提出には使えません。

</details>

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

**実験的なプロジェクトです。** Expo SDK 58とReact Native 0.88.2を使い、Fabricの内部APIに依存しています。[Android7から17のエミュレーター](CONTRIBUTING.md#exercise-the-android-apps)とiOSシミュレーターでテストしています。Android17の実機でもToDoの日本語入力とフォーカスを確認しました。iOSの実機は未確認です。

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
npm install --save-exact oxide-native@0.2.13
rustup target add wasm32-unknown-unknown
cargo init --lib --edition 2024
cargo add oxide-native@=0.2.13
cargo add serde --features derive
```

1. `Cargo.toml`の`[lib]`に`crate-type = ["cdylib", "staticlib"]`を設定します。カウンターを試すには、[サンプルのlib.rsとtests.rs](examples/counter/src)をアプリの`src/`にコピーします。
2. [app.json](examples/counter/app.json)の`expo.plugins`に`"oxide-native"`を追加します。`package.json`の`main`を`index.js`にし、[カウンターの起動処理](examples/counter/index.js)と同じ方法でRustアプリを登録します。
3. `npx oxide-native start --ios`または`npx oxide-native start --android`でビルドしてExpo Goを起動します。`generated/app.mjs`の生成だけなら`npx oxide-native build`を実行します。

アプリのディレクトリで`npx oxide-native doctor`を実行すると、Rustとnpmの版違い、Expoの設定漏れ、WebAssemblyの準備不足をビルド前に確認できます。

Rustとnpmの版が異なると、ビルドが成功しても新しい入力欄を表示できないことがあります。版違いの警告が出たら両方を同じ版にそろえてください。

起動中はアプリとローカル依存先のRustコードや`Cargo.toml`を保存すると再ビルドします。`include_str!`や`include_bytes!`で埋め込んだファイルの変更も反映します。`start`は初回のコンパイルに失敗しても修正を待ち、成功するとExpoを起動します。TypeScriptからは[起動と保存処理の型](packages/oxide-native/src/index.d.ts)を参照できます。

[文言と文字サイズを変更し、ビルドエラー中もカウントを続けるデモ(23秒、MP4)](docs/assets/embedded-files.mp4?raw=true)

リリース版を作る場合は、Macで[iOS用のターゲット](#iosで動かす)を追加します。Androidでは`rustup target add aarch64-linux-android x86_64-linux-android`を実行します。ネイティブプロジェクトを生成済みの場合は、`npx expo prebuild --platform ios --no-clean`または`npx expo prebuild --platform android --no-clean`を再実行してプラグインを反映します。

[RustのAPIリファレンス](https://docs.rs/oxide-native/) | [コンテナでサンプルを動かす手順](#カウンターを動かす)

### 会員番号や商品コードの入力

`identifier_input`は先頭の0や英字、記号を文字列のまま受け取り、自動修正を無効にします。iOSでは数字と記号のキーボードで始まります。

```rust
identifier_input(&s.number, "会員番号", "例 0012-AB", Msg::Number)
```

読み上げ名は欄ごとに異なる固定の名前にし、空欄に表示する入力例は別に指定します。書式はアプリ側で検証してください。

通常の入力欄にも`.accessibility_label("開始日")`で名前を付けられます。`.focus_next()`は画面の定義順に次の入力欄へ移り、最後の欄では編集を終えます。決定時に送信する欄には`.on_submit(Msg::Save)`を指定します。

複数行のメモには`text_area(&state.note, "メモを入力", Msg::Note)`を使います。改行キーで行を追加でき、変更のたびに改行を含む全文を受け取ります。`.focus_next()`や`.on_submit(...)`を指定すると、改行キーの動作が切り替わります。

### 長い文章を表示する

[メモの閲覧画面](packages/oxide-native/scripts/template/notes.rs)では、見出しを2行に収め、本文を長押しでコピーできます。iOSでは本文全体をコピーします。

```rust
col([
    text(&note.title).max_lines(2),
    text(&note.body).selectable(),
])
```

行数を制限しても元の文章は残ります。表示したくない情報はあらかじめ除いてください。

### 同じ入力欄を複数行に並べる

入力欄の変更を受け取る関数には、行ごとの値を持たせられます。入力と保存をまとめた部品なら、[部品のメッセージに行番号を付ける](scripts/fixtures/identifiers.rs)こともできます。

```rust
#[derive(Clone)]
enum Edit { Type(String), Save }

fn shops(names: &[String]) -> View<(usize, Edit)> {
    col(names.iter().enumerate().map(|(i, name)| {
        input(name, "店名", Edit::Type)
            .accessibility_label(format!("店舗{}の名前", i + 1))
            .on_submit(Edit::Save)
            .map(move |action| (i, action))
    }))
}
```

[行を追加、削除、並べ替えできる画面](scripts/fixtures/rows.rs)では、行番号の代わりに店舗固有のIDを使います。同じ親の中で重複しないIDを`row`や`col`に指定すると、表示順が変わっても同じ店の入力欄を引き継ぎます。

```rust
row([input(name, "店名", move |value| (shop_id, value))]).key(shop_id)
```

## カウンターを動かす

PodmanとKVMが使えるx86_64 Linux環境で実行します。RustとJavaScriptの両パッケージを同じコミットから取得するため、リポジトリ全体をクローンします。SDK、エミュレーター、ビルドツールはコンテナとボリュームに置きます。[テストだけならKVMは不要です](CONTRIBUTING.md#run-the-checks)。

```sh
git clone https://github.com/ponzu07/oxide-native.git
cd oxide-native
podman build -t localhost/oxide-native-dev containers
podman run --rm --init -it --name oxide-native-dev --cpus=3 --device=/dev/kvm \
  --security-opt label=disable -v "$PWD:/work" -v "$PWD/.git:/work/.git:ro" \
  -v oxide-native-sdk:/opt/android-sdk-linux -v oxide-native-gradle:/root/.gradle \
  -v "$PWD/containers/native-jobs.gradle:/root/.gradle/init.d/oxide-native.gradle:ro" \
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

Metroのログに`Android Bundled`と表示されたら、ホスト側の別のターミナルで次の2行を実行します。画面上の+ボタンを探してタップし、0から1に変わったことを確認して、画面を`counter.png`に保存します。

```sh
podman exec oxide-native-dev nice -n 10 node examples/counter/test/android.mjs --increment
podman exec oxide-native-dev adb -e exec-out screencap -p > counter.png
```

[カウンターの画面](examples/counter/src/lib.rs)で`48.0`を`96.0`に変更して保存します。再ビルドが終わったら、上の2行目だけをもう一度実行してください。カウントは1のまま、数字が大きくなります。

## ToDoアプリを動かす

[決定キーで追加・編集する動画(14秒)](docs/assets/todo-submit.mp4?raw=true) | [Androidの画面](docs/assets/tasks.png) | [Rustのソース](examples/todo/src/lib.rs) | [SQLiteへの保存処理](examples/todo/index.js)

[カウンターと同じコンテナ](#カウンターを動かす)でCtrl+Cを押してMetroを止め、次のコマンドを実行します。

```sh
npm run todo -- --localhost --android --port 8081 --max-workers 1
```

タスクの追加と編集は、画面のボタンかキーボードの決定キーで確定します。一覧をスクロールしたり、完了状態で絞り込んだり、直前の削除を取り消したりできます。タスク名と完了状態は再起動後も残ります。ホットリロード時やAndroidが画面を作り直したときは、保存内容が変わっていれば端末から読み直します。同じなら下書き、絞り込み、直前に削除したタスクも引き継ぎます。

`input`と`identifier_input`に決定キーの操作を指定できます。ToDoではボタンと同じメッセージを送ります。

```rust
input(&s.draft, "新しいタスク", Msg::Type).on_submit(Msg::Submit)
```

[ToDoの更新処理](examples/todo/src/lib.rs)では、入力をそのまま下書きに入れるときに`Update::Draft`を返し、一覧の再構築と保存用JSONの作成を省きます。絞り込みなど画面だけが変わるときは`Update::ViewOnly`、保存内容も変わるときは`Update::Render`を返します。

再起動後も続きを書けるようにするには、[Rustの保存対象](packages/oxide-native/scripts/template/notes.rs)に下書きを含め、[保存処理](packages/oxide-native/scripts/template/notes.js)で`saveOnEdit: true`を指定します。画面を作り直さない入力でも、編集のたびに保存内容を比較します。

ToDoは100件ごとにページを分けます。各ページの先頭は20件です。`scroll(rows).on_end_reached(Msg::More)`で末尾が近づいたことを受け取り、Rustから次の20件だけを送ります。ページ移動中も下書きが残り、絞り込みと保存は全件が対象です。[描画量の計測手順](CONTRIBUTING.md#run-the-checks)もあります。

開発中に[保存先を切り替える](docs/DESIGN.md#保存と再読み込み)ときは、読み書きに使うキーを`register`の第2引数の`key`にも指定します。

両サンプルをターミナルから操作するには、[エミュレーターでのテスト手順](CONTRIBUTING.md#exercise-the-android-apps)を参照してください。

### Androidの戻る操作

画面全体に`.on_back(Msg::Cancel)`を指定すると、Androidの「戻る」でメッセージを送れます。ToDoでは編集中なら取り消し、絞り込み中なら全件表示に戻ります。指定を外すとOSの標準動作に戻ります。iOSでも同じ操作ができるよう、画面にもボタンを用意します。

### 一覧のボタンを読み上げる

[ToDo](examples/todo/src/lib.rs)では、同じ「削除」が並んでもタスク名で区別できます。以下のAPIを使うには、Rustのクレートとnpmパッケージを両方ともv0.2.4以降に更新してください。

```rust
button("削除", Msg::Delete(index))
    .accessibility_label(format!("{}を削除", task.title))
```

`.checked(task.done)`を付けると、チェックボックスとして完了状態を伝えます。絞り込みには`.selected(active)`を使います。`.disabled(true)`はボタンを薄く表示し、タップ、キーボード、読み上げからの操作を無効にします。

[TalkBackで完了を切り替えて一覧を絞り込む動画(44秒、読み上げ文の表示あり、音声なし)](docs/assets/todo-talkback.mp4?raw=true)

## Catima Oxide

[Catimaの非公式移植版](apps/catima/)は、公開版0.2.12で作った会員証アプリです。[カード管理](apps/catima/src/wallet.rs)と[画面](apps/catima/src/ui.rs)をRustで、カメラやSQLiteとの連携をJavaScriptと端末側のモジュールで実装しています。

<a href="apps/catima/docs/demo.mp4?raw=true">
  <img src="apps/catima/docs/dark.png" width="175" alt="ダークモードのカード一覧">
  <img src="apps/catima/docs/detail.png" width="175" alt="カードの残高とメモ">
  <img src="apps/catima/docs/qr.png" width="175" alt="店頭用のQRコード">
</a>

[Androidの操作動画(34秒、MP4)](apps/catima/docs/demo.mp4?raw=true) | [横画面の操作動画(18秒、MP4)](apps/catima/docs/demo-wide.mp4?raw=true) | [見本のカードで試す](apps/catima/#試す)

## リリース版をビルドする

コンテナ内でCtrl+Cを押してMetroを止めます。カウンターは`npm run android`、ToDoアプリは`npm run android:todo`でビルドします。どちらのAPKにもarm64とx86_64用のライブラリが入り、サンプルのデバッグ用鍵で署名されます。[arm64専用のAPKを試す手順](CONTRIBUTING.md#test-the-arm64-build)もあります。

以前のプラグインでAndroidプロジェクトを生成済みの場合は、再ビルドの前に該当するサンプルのディレクトリで`npx expo prebuild --platform android --no-clean --no-install`を実行してください。

## ライセンス

Copyright 2026 handakun. oxide-nativeは[MIT](LICENSE-MIT)または[Apache-2.0](LICENSE-APACHE)を選べます。[Catima移植版](apps/catima/)は[GPL-3.0-or-later](apps/catima/LICENSE)です。
