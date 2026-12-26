# Contributing to oxide-native

Start with the [counter](examples/counter/src/lib.rs) for a small reproduction. Use the [ToDo app](examples/todo/src/lib.rs) for changes to text input, scrolling or persistence.

## Run the checks

From the repository root on x86_64 Linux, use Podman to run formatting checks, Clippy, Rust tests and the JavaScript tests against both converted apps. This needs no Android emulator or KVM.

```sh
podman build -t localhost/oxide-native-dev containers
podman run --rm --init --cpus=2 --security-opt label=disable \
  -v "$PWD:/work" -v "$PWD/.git:/work/.git:ro" \
  -v oxide-native-cargo:/root/.cargo/registry \
  localhost/oxide-native-dev nice -n 10 sh -ec 'npm ci && npm run check'
```

If you already have a [development container](README.md#run-the-counter) open, stop Metro and run `npm run check` there. Use `npm run bench` to measure the converted counter's size and update time in Node. This excludes Fabric and display time.

## Exercise the Android apps

For UI changes, try both Expo Go and the [release APK](README.md#release-build). Open one example at a time on the emulator and run its command from a second terminal.

- Start the counter at zero. The test taps both buttons and checks that a drag leaves the count unchanged.

  ```sh
  podman exec oxide-native-dev nice -n 10 node examples/counter/test/android.mjs
  ```

- Start ToDo on the default filter with an empty input. The test adds a temporary task, edits it, changes its status, filters the list and tests deletion and undo. It restarts the app twice. Use port 8081 for Expo Go.

  ```sh
  podman exec oxide-native-dev nice -n 10 node examples/todo/test/android.mjs
  ```

## Exercise the iOS apps

After [setting up the simulator](README.md#run-on-ios), stop Metro. Use a fresh iPhone simulator with the Xcode command line tools, CocoaPods and the `xcodeproj` Ruby gem installed. From the repository root, run one test at a time.

```sh
bash scripts/test-ios.sh counter release
bash scripts/test-ios.sh todo release
bash scripts/test-ios.sh counter expo-go
bash scripts/test-ios.sh todo expo-go
```

The tests start with an empty ToDo list. XCUITest checks the counter buttons and verifies that a completed task survives an app restart. Test results appear under `target/ios/`.

## Share a change

For bugs, include reproduction steps, expected and actual behavior, OS version, CPU architecture and whether the issue affects Expo Go or a release build. Remove personal data from logs and screenshots.

For pull requests, describe the user-visible change and how you verified it. Include a regression test for a bug fix or a short recording for a UI change.

Maintainers can follow the [publishing guide](docs/PUBLISHING.md) to check the npm package and Rust crate before tagging a release.
