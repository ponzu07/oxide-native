# oxide-nativeの設計メモ

Rustで画面とロジックを書き、React NativeのFabricとExpoを使ってOS標準のUIとして表示するフレームワーク。描画、レイアウト、ビルドはReact NativeとExpoに任せ、状態管理と差分計算だけをRustで行う。Reactは動かさない。

## 最初の公開で目指すこと

早く公開して反応を見る。

- `col`、`row`、`text`、`button`だけで作ったカウンターアプリが、Expo Goと本番ビルドの両方で、Androidエミュレータで動く。
- 動作確認はFedoraだけで行い、WindowsとMacは「未確認」とREADMEに書く。ビルド用のスクリプトはNodeで書き、OSに依存する処理を避ける。
- iOS、画像、一覧、入力欄、画面遷移は入れない。

Rustで書いてOS標準のUIを出すOSSは[uxide](https://github.com/k18k/uxide)や[Bern](https://github.com/AimesSoft/Bern)などがあるが、FabricとExpo Goに乗るものは2026-12-25時点で見つかっていない。他との違いはここになる。

## 仕組み

```
アプリ         状態、メッセージ、画面
  ↓
Rustの本体     画面の組み立て、差分計算、押した判定
  ↓ 変更点
JSの中継       変更点を読んでFabricを呼ぶ
  ↓
Fabric、Yoga、AndroidのView
```

| | 開発時 | 本番ビルド |
| --- | --- | --- |
| 動かす場所 | Expo Go | ビルドしたアプリ |
| Rustの形 | WASMにしてからJSに変換 | 機械語 |
| 中継からの呼び方 | JSの関数として呼ぶ | C++の薄い層を通して呼ぶ |

- 判断はすべてRustに置き、中継は渡すだけにする。開発時と本番で動きを変えないため。
- 変更点は数値の列で渡し、開発時も本番も同じ形式にする。
- 画面への反映は1回の操作につき1回までにし、変化がなければ反映しない。
- Reactを動かさないので、ボタンを押したかどうかの判定も自前になる。ほかの落とし穴は[blood-nativeの設計資料](https://github.com/erkamyaman/blood-native/blob/main/docs/ARCHITECTURE.md)にまとまっている。

```
crates/oxide-native      Rustの本体
packages/oxide-native    JSの中継、ビルド用のスクリプト、C++の層
examples/counter         カウンターアプリ
```

## アプリの書き方

目標とする形。

```rust
use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    count: i32,
}

#[derive(Clone)]
enum Msg {
    Add,
    Sub,
}

fn update(s: &mut State, msg: Msg) {
    match msg {
        Msg::Add => s.count += 1,
        Msg::Sub => s.count -= 1,
    }
}

fn view(s: &State) -> View<Msg> {
    col([
        text(s.count).size(48.0),
        row([button("-", Msg::Sub), button("+", Msg::Add)]).gap(12.0),
    ])
    .padding(24.0)
}

oxide_native::app!(State, update, view);
```

状態に付けるserdeの指定は、コードを保存して画面が切り替わっても値を残すために使う。最後の1行は、JSとC++から呼べる関数を書き出すためのマクロ。

## 決めたことと理由

| 決めたこと | 理由 |
| --- | --- |
| 開発時はWASMからJSに変換する | Expo GoのJSエンジンがWASMを実行できないため。変換にはBinaryenの`wasm2js`を使う |
| 本番にもJSの中継を残す | Expo Goと同じ中継を使え、React Nativeの更新で壊れる所も少ない。測って遅ければ、C++からFabricを直接呼ぶ形に替える |
| C++の薄い層を挟む | React Nativeの窓口であるJSIがC++のクラスで、Rustから直接呼べないため。C形式の窓口であるNode-APIがReact Nativeに入れば外せる |
| 本番用のRustはarm64とx86_64の両方を作る | 実機とエミュレータでCPUの種類が違うため |
| 状態は1か所にまとめる(Elm風) | 差分計算と合い、値を保った差し替えと、端末なしのテストがしやすい |
| 画面は普通の関数で書く | 補完や整形が効く。マクロは後から足せるが、先に入れると外しにくい |
| ボタンはViewとTextを組み合わせる | 配置をYogaに任せられ、iOSでも同じ作りになる。押したときの波紋はAndroid標準の効果を使う |
| Expo SDK 58、React Native 0.88で始める | 2026-12-25時点の安定版。SDK 59が安定版になったら上げる |
| ライセンスはMITとApache-2.0の両方 | Rustで一般的な形。著作権者は`handakun` |
| 参考元のコードは写さない | 考え方だけを参考にし、READMEに参考元として書く |
| READMEは英語で書く | 海外の反応も見るため。速さの数字は、自分たちで測るまで載せない |

## 準備

Fedoraでの手順。ダウンロードは約3.5GB。まだ実行していないので、違う所があれば直す。

```sh
# すべてリポジトリの中で実行する。版はmise.tomlに固定される
mise use rust@1.99.1 node@26 java@temurin-17
rustup target add wasm32-unknown-unknown aarch64-linux-android x86_64-linux-android

# この2行は~/.bashrcにも書いておく
export ANDROID_HOME=$HOME/Android/Sdk
export PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH

# Android SDK
mkdir -p $ANDROID_HOME/cmdline-tools
curl -fL -o /tmp/cmdline-tools.zip https://dl.google.com/android/repository/commandlinetools-linux-17093898_latest.zip
unzip /tmp/cmdline-tools.zip -d $ANDROID_HOME/cmdline-tools
mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest
sdkmanager --licenses
sdkmanager platform-tools emulator 'ndk;27.1.12297006' 'system-images;android-36;google_apis;x86_64'

# エミュレータ
avdmanager create avd -n oxide -k 'system-images;android-36;google_apis;x86_64' -d pixel_7
emulator -avd oxide
```

残りのAndroidの部品は、ライセンスに同意してあれば最初のビルドで自動で入る。

## 作る順番

1. **つながるかを確かめる**: 使い捨ての小さなコードで、Rustを変換したJSをExpo Goで動かし、文字を1つ表示する。変換後の大きさと、1回の更新にかかる時間を測る。
2. **Rustの本体**: 状態、画面の組み立て、差分計算を作る。端末なしのテストで、ボタンを押すと数字の変更だけが送られることを確かめる。
3. **Expo Go**: カウンターアプリが動き、コードを保存すると数字を保ったまま画面が変わる。
4. **本番ビルド**: 同じアプリが機械語で動く。変換したJSのほうで動いていないことも確かめる。
5. **公開**: 英語のREADMEとライセンス文を置き、確認した環境を書いて公開する。

## 決まっていないこと

- crates.ioとnpmに登録する時期。`oxide-native`は2026-12-25時点でどちらも空いているが、登録するまでは先に取られる可能性がある。

## 参考

- [blood-native](https://github.com/erkamyaman/blood-native): 同じ仕組みをBlood言語で作ったもの
- [ng-native](https://github.com/coralogix/ng-native): Reactを使わずにFabricへ描画する方式の元
- [craby](https://github.com/leegeunhyeok/craby): C++の層を挟んでRustをReact Nativeにつなぐ実例
- [React NativeのC++モジュールの資料](https://reactnative.dev/docs/the-new-architecture/pure-cxx-modules)
