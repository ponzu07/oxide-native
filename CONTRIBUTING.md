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

## Share a change

For bugs, include reproduction steps, expected and actual behavior, Android version, CPU architecture and whether the issue affects Expo Go or the release APK. Remove personal data from logs and screenshots.

For pull requests, describe the user-visible change and how you verified it. Include a regression test for a bug fix or a short recording for a UI change.

Maintainers can follow the [publishing guide](docs/PUBLISHING.md) to check the npm package and Rust crate before tagging a release.
