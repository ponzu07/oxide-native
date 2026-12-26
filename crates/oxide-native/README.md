# oxide-native

Define Android views and state transitions in Rust. The companion JavaScript package renders the views through React Native Fabric.

Start with the [counter](https://github.com/ponzu07/oxide-native/tree/main/examples/counter) or the [ToDo app](https://github.com/ponzu07/oxide-native/tree/main/examples/todo). Use matching versions of the Rust crate and JavaScript package. See the [project README](https://github.com/ponzu07/oxide-native#run-the-counter) for setup.

Set `crate-type = ["cdylib", "staticlib"]` in your app's `[lib]` section. The [counter source](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/src/lib.rs) shows how to define state, handle events and export the app for both builds.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
