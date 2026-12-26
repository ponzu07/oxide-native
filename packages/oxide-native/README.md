# oxide-native

Run a Rust UI in Expo Go and build it for Android or iOS. This package provides the CLI, the Fabric renderer and the native bridge for the [Rust crate](https://github.com/ponzu07/oxide-native/tree/main/crates/oxide-native).

For Expo SDK 58 and React Native 0.88.2, install matching versions of this package and the [Rust crate](https://crates.io/crates/oxide-native).

```sh
npm install --save-exact oxide-native@0.2.0
cargo add oxide-native@=0.2.0
```

Follow the [setup guide](https://github.com/ponzu07/oxide-native#install-in-an-expo-app) to configure the Rust library and platform targets.

Add `"oxide-native"` to [Expo's plugins](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/app.json) and register the app as in the [counter entry point](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/index.js). Run `npx oxide-native start --ios` or `npx oxide-native start --android` in the directory containing your app's Cargo.toml.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
