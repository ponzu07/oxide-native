# ![oxide-native - Build Android UIs in Rust](docs/assets/header.webp)

**English** | [日本語](README.ja.md)

Define views and handle input in Rust. Save a file to update a running app in **Expo Go**, then build the same Rust source for **Android and iOS**. React Native Fabric creates the native views. The app needs no React components.

[Install](#install-in-an-expo-app) | [iOS](#run-on-ios) | [Android](#run-the-counter) | [ToDo](#run-the-todo-app) | [Watch both demos (25s MP4)](docs/assets/demo.mp4?raw=true) | [Contribute](CONTRIBUTING.md)

[![Three taps set the count to 3. Changing the Rust font size from 48 to 96 enlarges the number without resetting it.](docs/assets/hot-reload.gif)](docs/assets/demo.mp4?raw=true)

*Recorded on an Android 16 emulator. The demo skips build time.*

## How it works

The [counter](examples/counter/src/lib.rs) is a complete example. Its view is a Rust function.

```rust
fn view(s: &State) -> View<Msg> {
    col([
        text(s.count).size(48.0),
        row([button("-", Msg::Sub), button("+", Msg::Add)]).gap(12.0),
    ])
    .padding(24.0)
}
```

- **In Expo Go**, the CLI compiles Rust to WebAssembly and converts it to JavaScript with Binaryen. Hot reload restores state when the new code can read it.
- **In a release build**, a C++ TurboModule calls the compiled Rust library. Both builds use the same JavaScript bridge to send changes to Fabric. Yoga handles layout.

**Experimental.** This project uses internal Fabric APIs in React Native 0.88.2 with Expo SDK 58. Testing covers an Android 16 emulator and the iOS Simulator. Physical devices are untested.

## Run on iOS

Install Xcode, an iPhone simulator, CocoaPods, Node.js and rustup on your Mac. The examples target iOS 16.4 or later. On Intel Macs, replace `aarch64-apple-ios-sim` with `x86_64-apple-ios` below.

```sh
git clone https://github.com/ponzu07/oxide-native.git
cd oxide-native
npm ci
rustup target add wasm32-unknown-unknown aarch64-apple-ios-sim aarch64-apple-ios
npm start -- --ios
```

Stop Metro with Ctrl+C before switching apps. Run `npm run todo -- --ios` for ToDo. For a release build in the simulator, run `npm run ios` or `npm run ios:todo`. The Expo plugin adds the Rust build to Xcode, and CocoaPods links the native module.

[iOS workflow](https://github.com/ponzu07/oxide-native/actions/workflows/ios.yml) | [Run the UI tests](CONTRIBUTING.md#exercise-the-ios-apps)

## Install in an Expo app

Use the same version from [npm](https://www.npmjs.com/package/oxide-native) and [crates.io](https://crates.io/crates/oxide-native) for Android and iOS. For an Expo SDK 58 app with React Native 0.88.2, run these commands beside `package.json`. Skip `cargo init` if the app already has a Rust library.

```sh
npm install --save-exact oxide-native@0.2.0
rustup target add wasm32-unknown-unknown
cargo init --lib --edition 2024
cargo add oxide-native@=0.2.0
cargo add serde --features derive
```

1. Set `crate-type = ["cdylib", "staticlib"]` under `[lib]` in `Cargo.toml`. To try the counter, copy [lib.rs and tests.rs](examples/counter/src) into the app's `src/` directory.
2. Add `"oxide-native"` to `expo.plugins` in [app.json](examples/counter/app.json). Set `main` in `package.json` to `index.js` and use the [counter entry point](examples/counter/index.js) to register your Rust app.
3. Run `npx oxide-native start --ios` or `npx oxide-native start --android` to build and launch Expo Go. To generate only `generated/app.mjs`, run `npx oxide-native build`.

For release builds, install the [iOS targets](#run-on-ios) on a Mac or run `rustup target add aarch64-linux-android x86_64-linux-android` for Android. If the native project already exists, rerun `npx expo prebuild --platform ios` or `npx expo prebuild --platform android` to apply the plugin.

[Rust API reference](https://docs.rs/oxide-native/) | [Container setup and complete example](#run-the-counter)

## Run the counter

Use the full checkout so the Rust and JavaScript packages match. On x86_64 Linux with Podman and KVM, start a container from the repository root. The SDK, emulator and build tools stay in the container and its volumes. [Run the tests without KVM](CONTRIBUTING.md#run-the-checks) if you only need the toolchain.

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

In the container, install the dependencies and start the headless emulator. The first run downloads several GB.

```sh
npm ci
sdkmanager emulator 'system-images;android-36;google_apis;x86_64' \
  'ndk;27.1.12297006' 'platforms;android-37.0' 'build-tools;37.0.0' 'cmake;3.22.1'
node containers/emulator.mjs
export EXPO_NO_DEV_MENU=1
npm start -- --localhost --android --port 8081 --max-workers 1
```

After Metro finishes bundling, run these commands in another terminal to tap **+** and capture the screen.

```sh
podman exec oxide-native-dev adb -e shell input tap 320 660
podman exec oxide-native-dev adb -e exec-out screencap -p > counter.png
```

Change `48.0` to `96.0` in [the Rust view](examples/counter/src/lib.rs) and save. After the rebuild, repeat the screenshot command. The number grows and the count stays at 1.

## Run the ToDo app

[View the Android screenshot](docs/assets/tasks.png) | [Read the Rust app](examples/todo/src/lib.rs) | [See how SQLite is connected](examples/todo/index.js)

In the [same container](#run-the-counter), stop Metro with Ctrl+C, then run the second example.

```sh
npm run todo -- --localhost --android --port 8081 --max-workers 1
```

The Japanese-language example supports text input, scrolling, editing, completion filters and undoing the last deletion. Task titles and completion status survive restarts. Hot reload also preserves the draft, filter and last deleted task.

See the [emulator tests](CONTRIBUTING.md#exercise-the-android-apps) to try both examples from the terminal.

## Release build

Stop Metro with Ctrl+C. Run `npm run android` for the counter or `npm run android:todo` for ToDo in the container. Both APKs include arm64 and x86_64 libraries and use the example's debug signing key.

If you already generated an Android project with an older version of the plugin, run `npx expo prebuild --platform android --no-clean --no-install` from that example's directory before rebuilding.

## Prior work

[blood-native](https://github.com/erkamyaman/blood-native) and [ng-native](https://github.com/coralogix/ng-native) explored driving Fabric directly. [craby](https://github.com/leegeunhyeok/craby) demonstrates bridging Rust to React Native through C++.

## License

Copyright 2026 handakun. Available under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
