# oxide-native

Run a Rust UI in Expo Go and build it into an Android APK. This package provides the CLI, the Fabric renderer and the Android bridge for the [Rust crate](https://github.com/ponzu07/oxide-native/tree/main/crates/oxide-native).

Use matching versions of the npm package and the Rust crate. Follow the [setup guide](https://github.com/ponzu07/oxide-native#run-the-counter) to run the examples with Expo SDK 58 and React Native 0.88.2.

In your app, add `"oxide-native"` to [Expo's plugins](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/app.json) and register the app as in the [counter entry point](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/index.js). Run `npx oxide-native start --android` in the directory containing your app's Cargo.toml.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
