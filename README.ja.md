# ![oxide-native - RustでAndroidとiOSのUIを作る](docs/assets/header.webp)

[English](README.md) | **日本語**

oxide-nativeでは、AndroidとiOSの画面と入力処理をRustで書けます。コードを保存するとExpo Goで動作中のアプリに変更が反映されます。同じRustコードから両OS向けのリリース版も作れます。画面の描画にはReact NativeのFabricを使い、Reactコンポーネントを書く必要はありません。

[新規作成](#新しいアプリを作る) | [導入する](#expoアプリに導入する) | [iOS](#iosで動かす) | [Android](#カウンターを動かす) | [ToDo](#todoアプリを動かす) | [Catima移植版](apps/catima/) | [カウンターとToDoのデモ(25秒、MP4)](docs/assets/demo.mp4?raw=true) | [開発に参加する](CONTRIBUTING.md)

[![3回タップしてカウントを3にした後、Rustで文字サイズを48から96に変更すると、3のまま数字が大きくなります。](docs/assets/hot-reload.gif)](docs/assets/demo.mp4?raw=true)

*Android16エミュレーターで録画し、ビルドの待ち時間を省いています。*

## 新しいアプリを作る

Node.js、npm、rustupが使える環境で実行します。新しいディレクトリか空のディレクトリにカウンターを作成します。

npmで公開中の最新版を使い、作成したアプリのnpmとRustの依存先を同じ版に固定します。

```sh
npx oxide-native@latest init my-app
cd my-app
npm install
rustup target add wasm32-unknown-unknown
npm start
```

QRコードをExpo Goで開きます。+ボタンを押してから`src/lib.rs`の文字サイズを変更して保存すると、カウントを保ったまま数字の大きさが変わります。

最初のコマンドに`--name "読書 メモ📚"`を付けると、ディレクトリ名を変えずに端末での表示名を指定できます。アプリIDと保存先は変わりません。

`--icon ./logo.png`を付けると、正方形のPNGを`assets/icon.png`にコピーします。AndroidとiOSのアプリアイコンにはこのコピーを使います。

`--app-id jp.example.notes`を付けると、AndroidとiOSに同じ識別子を設定できます。同名のアプリを1台で試すときは別々の識別子を使います。省略時は配布前に`app.json`の識別子を変更してください。

作成したディレクトリで`npm test`を実行すると、端末を起動せずに`src/lib.rs`の処理をテストできます。

最初のコマンドの末尾にオプションを付けると、別のアプリを作れます。

| オプション | ひな形 | 試せる操作 |
| --- | --- | --- |
| `--template form` | [カード入力](packages/oxide-native/scripts/template/form.rs) | 「次へ」で未入力のカード名と番号を確認し、メモの決定キーでプレビューを開く |
| `--template notes` | [メモ](packages/oxide-native/scripts/template/notes.rs) | 複数行の本文を入力し、[端末に自動保存](packages/oxide-native/scripts/template/notes.js)した続きを再起動後に書く |
| `--template todo` | [ToDo](packages/oxide-native/scripts/template/todo.rs) | タスクの追加と編集、完了、削除の取り消し。アプリを開き直して[保存したタスク](packages/oxide-native/scripts/template/todo.js)を確認 |

Androidのデモ(MP4) | [カード入力と再編集(19秒)](docs/assets/card-form.mp4?raw=true) | [メモの保存、再起動と追記(21秒)](docs/assets/notes.mp4?raw=true) | [タスクの編集、完了と削除の取り消し(20秒)](docs/assets/tasks-template.mp4?raw=true)

<details>
<summary>Podmanで作成してExpo Goで開く(x86_64 Linux)</summary>

GitHubから取得したリポジトリのルートで実行します。RustとNode.jsはコンテナ内で動きます。初回は開発用イメージを作り、アプリをビルドしてテストします。

```sh
containers/expo init ../my-app
containers/expo start ../my-app 192.168.1.20
```

最初のコマンドには上の表のひな形、`--name`、`--icon`、`--app-id`を指定できます。PCとスマートフォンを信頼できる同じネットワークにつなぎ、`192.168.1.20`をPCのIPv4アドレスに変えてください。Expo GoでQRコードを開き、`../my-app/src/lib.rs`を編集します。Ctrl+Cで終了し、次回は2行目だけで起動できます。

8081番を使っている場合は、起動コマンドの末尾に`--port 8082`を付けます。

初回の導入後は`containers/expo doctor ../my-app`でExpo Goの設定を確認できます。アプリを読み取り専用で開き、通信やビルドは行いません。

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
npm install --save-exact oxide-native@0.2.30
rustup target add wasm32-unknown-unknown
cargo init --lib --edition 2024
cargo add oxide-native@=0.2.30
cargo add serde --features derive
```

1. `Cargo.toml`の`[lib]`に`crate-type = ["cdylib", "staticlib"]`を設定します。カウンターを試すには、[サンプルのlib.rsとtests.rs](examples/counter/src)をアプリの`src/`にコピーします。
2. [app.json](examples/counter/app.json)の`expo.plugins`に`"oxide-native"`を追加します。`package.json`の`main`を`index.js`にし、[カウンターの起動処理](examples/counter/index.js)と同じ方法でRustアプリを登録します。
3. `npx oxide-native start --ios`または`npx oxide-native start --android`でビルドしてExpo Goを起動します。`generated/app.mjs`の生成だけなら`npx oxide-native build`を実行します。

アプリのディレクトリで`npx oxide-native doctor`を実行すると、Rustとnpmの版違い、Expoの設定漏れ、WebAssemblyの準備不足をビルド前に確認できます。

Rustとnpmの版が異なると、ビルドが成功しても新しい入力欄を表示できないことがあります。版違いの警告が出たら両方を同じ版にそろえてください。

リリース前は`npx oxide-native doctor --platform android`または`npx oxide-native doctor --platform ios`で、Rustの標準ライブラリと依存先を追加で確認できます。Androidはarm64とx86_64、iOSは実機とNode.jsのCPUに対応するシミュレーターが対象です。

起動中はアプリとローカル依存先のRustコードや`Cargo.toml`を保存すると再ビルドします。`include_str!`や`include_bytes!`で埋め込んだファイルの変更も反映します。`start`は初回のコンパイルに失敗しても修正を待ち、成功するとExpoを起動します。TypeScriptからは[起動と保存処理の型](packages/oxide-native/src/index.d.ts)を参照できます。

古い更新日時のままファイルを復元すると、Cargoが復元前のビルド結果を使うことがあります。CLIがこれを検知した場合、元のファイルの更新日時を保ったまま一時ディレクトリで再ビルドします。

[文言と文字サイズを変更し、ビルドエラー中もカウントを続けるデモ(23秒、MP4)](docs/assets/embedded-files.mp4?raw=true)

リリース版を作る場合は、Macで[iOS用のターゲット](#iosで動かす)を追加します。Androidでは`rustup target add aarch64-linux-android x86_64-linux-android`を実行します。ネイティブプロジェクトを生成済みの場合は、`npx expo prebuild --platform ios --no-clean`または`npx expo prebuild --platform android --no-clean`を再実行してプラグインを反映します。

[RustのAPIリファレンス](https://docs.rs/oxide-native/) | [コンテナでサンプルを動かす手順](#カウンターを動かす)

### 会員番号や商品コードの入力

`identifier_input`は先頭の0や英字、記号を文字列のまま受け取り、自動修正を無効にします。iOSでは数字と記号のキーボードで始まります。

```rust
identifier_input(&s.number, "会員番号", "例 0012-AB", Msg::Number).max_length(12)
```

`.max_length(12)`で入力と貼り付けの上限を指定します。UTF-16の単位で数えるため、`本📚`は3単位です。既存の値は切り捨てません。`.max_length(0)`で解除できます。

1行の欄に`.keyboard_type(KeyboardType::NumberPad)`を付けると数字キーを表示できます。小数は`DecimalPad`、電話番号は`PhonePad`、メールは`EmailAddress`、URLは`Url`です。URLの入力には、iOSでは専用キー、Androidでは自動訂正を切った文字キーを使います。`Default`で元に戻せます。端末や貼り付けで入力できる文字が異なるため、値はアプリで確認してください。

UIテストでは`.test_id("card-number")`で[フォーム](packages/oxide-native/scripts/template/form.rs)の番号欄を指定できます。表示や読み上げ名が変わっても同じIDを使えます。画面内で重複しない名前を付け、個人情報は含めないでください。

Rustのテストでは[`testing::find`](https://docs.rs/oxide-native/latest/oxide_native/testing/fn.find.html)で同じIDの部品を選べます。フォームのひな形で`npm test`を実行すると、確認画面から編集に戻っても会員番号の先頭の0が残るか、端末なしで確認できます。

[`next_input()`](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Element.html#method.next_input)で「次へ」の移動先を取得し、`test_id()`でどの欄か確認できます。読み取り専用の欄は飛ばします。フォームのひな形では名前から番号、メモの順に進みます。

`find(&form, "card-preview")?.accessibility().disabled`で、確認ボタンが無効かを調べられます。[読み上げ名、見出し、チェック、選択状態](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Accessibility.html)も確認できます。実際の読み上げは端末で確認してください。

読み上げ名は欄ごとに異なる固定の名前にし、空欄に表示する入力例は別に指定します。書式はアプリ側で検証してください。

通常の入力欄にも`.accessibility_label("開始日")`で名前を付けられます。`.focus_next()`は画面の定義順に次の入力欄へ移り、最後の欄では編集を終えます。決定時に送信する欄には`.on_submit(Msg::Save)`を指定します。

入力のたびに絞り込むには`search_input(&state.query, "検索", Msg::Query)`を使います。キーボードに検索キーを指定し、Androidでは全画面入力を抑えます。検索キーを押したときにも処理するには`.on_submit(Msg::Search)`を付けます。

`.disabled(true)`を付けると値を表示したまま編集を無効にします。`.focus_next()`は無効な欄を飛ばします。

`.auto_focus(editing)`は表示時に`editing`が`true`のときと、`false`から`true`に変わったときに入力欄を選びます。再描画では入力先を変えません。同時に指定すると編集できる最初の欄を選びます。

`.on_focus_change(Msg::Focus)`は入力欄に移ると`true`、離れると`false`を渡します。[欄を離れてから必須項目を確認する例](scripts/fixtures/focus.rs)では、編集中に受け取った値を使います。欄を削除または無効化したときは通知されないことがあります。

複数行のメモには`text_area(&state.note, "メモを入力", Msg::Note)`を使います。改行キーで行を追加でき、変更のたびに改行を含む全文を受け取ります。`.focus_next()`や`.on_submit(...)`を指定すると、改行キーの動作が切り替わります。

### 長い文章を表示する

[メモの閲覧画面](packages/oxide-native/scripts/template/notes.rs)では、見出しを2行に収め、本文を長押しでコピーできます。iOSでは本文全体をコピーします。

```rust
col([
    text(&note.title).max_lines(2),
    text(&note.body).selectable(),
])
```

`button(title, Msg::Open).max_lines(1)`でボタンの文字も1行に制限できます。末尾が省略されても読み上げ名は変わりません。`max_lines(0)`で制限を解除できます。

`button(title, Msg::Open).single_line(Ellipsis::Middle)`は中央を省略し、店名の先頭と末尾の支店名を残します。ファイル名など末尾を優先したい文章には`text(path).single_line(Ellipsis::Start)`を使います。

ボタンの内側には上下左右に8の余白が入ります。以前と同じ幅にするには`.padding(0.)`を付けます。`button(title, Msg::Open).padding(12.).padding_vertical(4.)`で左右に12、上下に4の余白を取ります。左右だけを変えるには`padding_horizontal`を使います。`padding`は上下左右をまとめて設定します。

`text("本棚").heading()`で、読み上げ機能から探せる見出しにできます。文字の大きさと太さは別に指定します。

`text("30 pt").accessibility_label("30ポイント")`で本文に読み上げ名を付けられます。画面の文字とコピーする内容は`30 pt`のままです。空白だけの読み上げ名を指定すると本文に戻ります。

行数を制限しても元の文章は残ります。表示したくない情報はあらかじめ除いてください。

### 端末の配色に合わせる

[ToDoの入力中にダーク表示へ切り替えて保存する動画(16秒、MP4)](docs/assets/appearance.mp4?raw=true)

[Expoの設定](https://docs.expo.dev/develop/user-interface/color-themes/)で`app.json`の`expo.userInterfaceStyle`を`"automatic"`にします。Android用に`npx expo install expo-system-ui`を実行し、アプリを再ビルドします。

```rust
use oxide_native::prelude::*;

fn update(_: &mut (), _: ()) {}

fn view(_: &(), scheme: ColorScheme) -> View<()> {
    let (ink, paper) = match scheme {
        ColorScheme::Light => (0xff172d34, 0xfff2f6f6),
        ColorScheme::Dark => (0xffe6f5f2, 0xff102120),
    };
    col([text("本棚").color(ink)]).grow().background(paper)
}

oxide_native::app!((), update, themed = view);
```

配色が変わると、現在の状態で画面を作り直します。[ToDoの例](examples/todo/src/lib.rs)では、入力中のタスクと絞り込みを維持します。配色を取得できないときはライト表示になります。

画面全体に色を付けるには、一番外側の列、行、スクロール領域に不透明な背景色を指定します。上下の余白にも同じ色が付き、ステータスバーの文字色が切り替わります。

入力文字と入力例の既定色は、入力欄と親の背景色に合わせて変わります。文字色を指定した場合は、その色を使います。

### 画面幅と文字倍率に合わせる

`responsive = view`を指定すると、画面幅や文字倍率に応じて配置を変えられます。[ToDo](examples/todo/src/lib.rs)では画面が狭いときや文字が大きいときに、操作ボタンを入力欄やタスク名の下に移します。

<p>
  <img src="docs/assets/draft-default.png" width="210" alt="標準表示でタスクを編集中。入力欄の右に保存と取消">
  <img src="docs/assets/draft-200.png" width="210" alt="幅320dp、文字200%に変更後も下書きとカーソルが残り、入力欄の下に保存と取消">
</p>

*Android16のエミュレーターで入力中に標準表示から幅320dp、文字200%に切り替えています。*

```rust
use oxide_native::prelude::*;

fn update(_: &mut (), _: ()) {}

fn view(_: &(), window: Window) -> View<()> {
    let actions = [button("編集", ()), button("削除", ())];
    if window.width < 360.0 || window.font_scale >= 1.5 {
        col(actions).stretch().gap(8.0)
    } else {
        row(actions).gap(16.0)
    }
}

oxide_native::app!((), update, responsive = view);
```

`width`と`height`は[アプリのウィンドウ](https://reactnative.dev/docs/dimensions)の大きさで、取得前は0です。`color_scheme`で配色も分かります。文字の拡大はOSに任せ、`font_scale`は配置の判断に使います。Androidでは設定画面からアプリに戻ると文字倍率が反映されます。

`keyboard_height`は[ソフトキーボードの高さ](https://reactnative.dev/docs/keyboard)です。非表示のときや通知を受け取れない環境では0です。iOSではキーボードを表示したまま高さが変わったときも反映します。ToDoでは横向きや入力中に高さが足りないとき、見出しを隠し、タスクと絞り込みを一緒にスクロールできます。キーボードや入力中のウィンドウの高さだけが変わっても、表示と画面の向きが同じなら、指を離したときにボタンの操作を確定します。

Androidで入力欄の隣にボタンを残したいときは、その欄に`.disable_fullscreen_input()`を付けます。キーボードによっては全画面表示になることがあります。iOSの動作は変わりません。

### JavaScriptから画面に通知する

起動時と[アプリが前面に戻ったとき](https://reactnative.dev/docs/appstate)に日付を更新します。`src/lib.rs`で画面全体に`.on_message()`を指定し、`index.js`から文字列を送ります。

```rust
use oxide_native::prelude::*;

fn update(date: &mut String, today: String) {
    *date = today;
}

fn view(date: &String) -> View<String> {
    text(date).on_message(|s| s.strip_prefix("date/").map(str::to_owned))
}

oxide_native::app!(String, update, view);
```

```js
const {AppState} = require('react-native');
const {register} = require('oxide-native');

register(__DEV__ ? require('./generated/app.mjs') : null, undefined, {
  subscribe(send) {
    const refresh = () => send('date/' + new Date().toLocaleDateString());
    refresh();
    return AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
  },
});
```

`None`を返した通知は無視します。`subscribe`から解除用の関数か`remove()`を持つオブジェクトを返すと、再読み込みや画面の作り直しで自動的に解除します。

### Rustから確認ダイアログを開く

`--template notes`でメモを書き、「Read」から「Clear note」を押すと[確認ダイアログ](https://reactnative.dev/docs/alert)が開きます。「Cancel」ならメモを残し、「Clear」で端末の保存内容も消します。

1. [Rustの更新処理](packages/oxide-native/scripts/template/notes.rs)の戻り値を`Response`にします。ダイアログを開くときは`Update::ViewOnly.send("confirm-clear")`、表示と保存だけを更新するときは`Update::Render.into()`を返します。
2. [JavaScript](packages/oxide-native/scripts/template/notes.js)の`register`の第3引数に`onCommand(command, send)`を指定します。描画と保存の処理後に呼ばれます。
3. 確認を受けたら`send("clear")`で返事を送ります。閲覧画面の`.on_message()`だけが受け取ります。

再読み込みや画面の作り直しで、処理待ちの依頼と以前の画面への返事は無効になります。

### 画像を表示する

[アプリの起動処理](examples/todo/index.js)で画像に名前を付けます。保存処理を使わない場合は第2引数に`undefined`を渡します。

```js
register(__DEV__ ? require('./generated/app.mjs') : null, undefined, {
  images: {shop: require('./assets/shop.png')},
});
```

Rustから同じ名前を指定すると、縦横比を保って幅と高さに収まるように表示します。飾りの画像は読み上げ名を省きます。

```rust
image("shop", 80, 60).accessibility_label("駅前書店")
```

`{uri: photoUri}`でも登録できます。未登録の名前を指定すると、表示枠と読み上げ名だけが残ります。

写真が多い場合は、表示する画像の名前から参照先を返す関数を渡せます。画面を組み立てるときに同期的に呼び出すので、通信や重い処理は先に済ませておきます。写真を差し替えたら、Rust側でも新しい名前を使います。

```js
register(app, storage, {images: name => photos.get(name)});
```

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

[ToDoの更新処理](examples/todo/src/lib.rs)では、入力をそのまま下書きに入れるときに`Update::Draft`を返し、一覧の再構築と保存用JSONの作成を省きます。絞り込みなど画面だけが変わるときは`Update::ViewOnly`、保存内容も変わるときは`Update::Render`を返します。ボタンを押したまま指を滑らせてタップを取り消しても、下書きは確定しません。

再起動後も続きを書けるようにするには、[Rustの保存対象](packages/oxide-native/scripts/template/notes.rs)に下書きを含め、[保存処理](packages/oxide-native/scripts/template/notes.js)で`saveOnEdit: true`を指定します。画面を作り直さない入力でも、編集のたびに保存内容を比較します。

保存に失敗したときは、空き容量を確保してアプリに戻ると[保存を再試行](docs/DESIGN.md#保存と再読み込み)します。再試行には最後に保存しようとした内容を使います。次の下書きは、入力ごとの保存を有効にするか内容を確定するまで画面に残ります。保存が済むまでアプリを終了しないでください。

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

`.checked(task.done)`を付けると、チェックボックスとして完了状態を伝えます。絞り込みには`.selected(active)`を使います。`.disabled(true)`はタップ、キーボード、読み上げからの操作を無効にします。無効なボタンは背景を薄くし、文字が読みにくいときは指定した文字色も調整します。

[TalkBackで完了を切り替えて一覧を絞り込む動画(44秒、読み上げ文の表示あり、音声なし)](docs/assets/todo-talkback.mp4?raw=true)

## Catima Oxide

[Catimaの非公式移植版](apps/catima/)は、公開版0.2.27で作った会員証アプリです。[カード管理](apps/catima/src/wallet.rs)と[画面](apps/catima/src/ui.rs)をRustで、カメラやSQLiteとの連携をJavaScriptと端末側のモジュールで実装しています。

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
