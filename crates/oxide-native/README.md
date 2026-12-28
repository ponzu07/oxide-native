# oxide-native

Define views and state transitions in Rust. The companion JavaScript package renders the views through React Native Fabric on Android and iOS.

Install matching versions of this crate and the [npm package](https://www.npmjs.com/package/oxide-native) in your Expo app.

```sh
cargo add oxide-native@=0.2.2
npm install --save-exact oxide-native@0.2.2
```

See the [setup guide](https://github.com/ponzu07/oxide-native#install-in-an-expo-app) or try the [counter](https://github.com/ponzu07/oxide-native/tree/main/examples/counter) and [ToDo app](https://github.com/ponzu07/oxide-native/tree/main/examples/todo).

Set `crate-type = ["cdylib", "staticlib"]` in your app's `[lib]` section. The [counter source](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/src/lib.rs) shows how to define state, handle events and export the app for both builds.

## Membership numbers and product codes

```rust
identifier_input(&s.number, "Member ID", "e.g. 0012-AB", Msg::Number)
```

`identifier_input` keeps leading zeros and disables autocorrection. Use a unique, stable screen reader label for each field. The hint can change. Validate the format in your app.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
