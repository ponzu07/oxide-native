# oxide-native

Define views and state transitions in Rust. The companion JavaScript package renders the views through React Native Fabric on Android and iOS.

For iOS, use the [source checkout](https://github.com/ponzu07/oxide-native#run-on-ios). The 0.1.1 release supports Android.

Install matching versions of this crate and the [npm package](https://www.npmjs.com/package/oxide-native) in your Expo app.

```sh
cargo add oxide-native@=0.1.1
npm install --save-exact oxide-native@0.1.1
```

See the [setup guide](https://github.com/ponzu07/oxide-native#install-in-an-expo-app) or try the [counter](https://github.com/ponzu07/oxide-native/tree/main/examples/counter) and [ToDo app](https://github.com/ponzu07/oxide-native/tree/main/examples/todo).

Set `crate-type = ["cdylib", "staticlib"]` in your app's `[lib]` section. The [counter source](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/src/lib.rs) shows how to define state, handle events and export the app for both builds.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
