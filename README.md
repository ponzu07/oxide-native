# oxide-native

Write an Android UI in Rust. Fabric creates the native views and Yoga lays them out. Rust owns the state, handles taps and sends only the changed text when the counter updates. There is no React component tree for the app.

```rust
fn view(s: &State) -> View<Msg> {
    col([
        text(s.count).size(48.0),
        row([button("-", Msg::Sub), button("+", Msg::Add)]).gap(12.0),
    ])
    .padding(24.0)
}
```

The [counter](examples/counter/src/lib.rs) shows the full app. This prototype supports columns, rows, text and buttons on Android. It uses internal Fabric APIs in React Native 0.88.2 with Expo SDK 58.

Tested on Fedora 45 with Podman, KVM and an Android 16 x86_64 emulator in both Expo Go 58.0.7 and a release APK. The arm64 build has not been run on hardware. Windows and macOS are untested.

## Run the counter

On x86_64 Linux with Podman and KVM, run the following from the repository root. The SDK, emulator and build tools stay in the container and its volumes.

```sh
podman build -t localhost/oxide-native-dev containers
podman run --rm -it --name oxide-native-dev --cpus=3 --device=/dev/kvm \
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
npm start -- --localhost --android --max-workers 1
```

Expo Go runs the Rust code converted to JavaScript via WebAssembly and Binaryen. Edit the font size in [the view](examples/counter/src/lib.rs). Saving rebuilds the app and keeps the number if the state still deserializes.

From another terminal, run the tap and drag test on a freshly opened counter at zero. The last two commands tap **+** on the bundled emulator profile and capture the result.

```sh
podman exec oxide-native-dev node examples/counter/test/android.mjs
podman exec oxide-native-dev adb shell input tap 320 643
podman exec oxide-native-dev adb exec-out screencap -p > counter.png
```

## Release build

Stop Metro with Ctrl+C and run `npm run android` in the container. The Android build links Rust for arm64 and x86_64. A C++ TurboModule calls Rust directly. The JS bridge still drives Fabric. The local release APK uses the example's debug signing key.

## Checks

- `npm test` runs the Rust tests, converts the counter and tests the JS bridge.
- `npm run bench` measures the converted size and the time from a tap to the text change in Node. This excludes Fabric and display time.

## Prior work

[blood-native](https://github.com/erkamyaman/blood-native) and [ng-native](https://github.com/coralogix/ng-native) explored driving Fabric directly. [craby](https://github.com/leegeunhyeok/craby) demonstrates bridging Rust to React Native through C++.

## License

Copyright 2026 handakun. Available under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
