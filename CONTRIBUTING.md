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

If you already have a [development container](README.md#run-the-counter) open, stop Metro and run `npm run check` there.

Use `npm run bench` for counter updates and `npm run bench:todo` for lists of up to 2,500 tasks. ToDo measures typing and submission times and serialization calls over 100 edits. It reports bytes sent from Rust and new Fabric nodes for a checkbox toggle and for scrolling from the first page to the end. Both benchmarks use a mock renderer in Node.

The [Catima port](apps/catima/README.en.md) has its own lockfiles and tests against the published packages. Run `npm ci --prefix apps/catima` before testing it.

## Exercise the Android apps

For UI changes, try both Expo Go and the [release APK](README.md#release-build). Open one example at a time on the emulator and run its command from a second terminal.

On Android 16, allow three CPUs for the container to reduce startup delays. Wait for `Android is ready.` before installing the app. The helper waits for startup broadcasts. It may reboot its own emulator up to twice if the system UI, file picker or launcher stops, or if an error dialog blocks input. This preserves app data.

- Start the counter at zero. The test taps both buttons and checks that a drag leaves the count unchanged.

  ```sh
  podman exec oxide-native-dev nice -n 10 node examples/counter/test/android.mjs
  ```

  Add `--keys` to check that Tab and the arrow keys move focus between buttons and that Enter, Space and the directional pad's center button activate them.

- Start ToDo on the default filter with an empty input. The test adds a temporary task, edits it, changes its status, filters the list and tests deletion and undo. It restarts the app twice. Use port 8081 for Expo Go.

  ```sh
  podman exec oxide-native-dev nice -n 10 node examples/todo/test/android.mjs
  ```

  Add `--submit` to add and edit tasks with Enter. Use `--back` to cancel editing and clear a filter with Android Back. On a test emulator running the APK, add `--display` to verify that unsaved input survives changes to font size and display density. The test restores both settings.

  Use an empty ToDo list on a test emulator and the release APK built in the same checkout. The test sends the final characters of a Japanese task while Add or Save is pressed. It checks keyboard and accessibility focus when toggling completion, and keyboard focus when a filter empties or restores the list. It also covers composition, emoji, keyboard submission, editing after a restart and scrolling to the 21st task.

  The storage test temporarily blocks SQLite writes for a test task. It recreates the activity, restores writes and checks that the task survives a process restart.

  ```sh
  podman exec oxide-native-dev nice -n 10 bash examples/todo/test/input.sh
  ```

  Add `--pages` to enter 101 tasks on an empty test emulator, switch pages with a draft, delete and restore the last task, then mark it complete. The test checks the filter after a restart and leaves the 101 tasks on the emulator.

  To check spoken labels on a test emulator with TalkBack, turn on **Display speech output** in TalkBack's advanced developer settings. Use the directional pad to move between a task's checkbox, Edit and Delete. Each label should include the task title. Complete the only task and select the incomplete filter. As in the [demo](docs/assets/todo-talkback.mp4?raw=true), focus should stay on the checkbox when toggled and on the filter when the list empties.

- Start Catima Oxide with an empty wallet. Follow the [Android test instructions](apps/catima/README.en.md#development) to exercise sharing, backup import, scanning and presentation.

To try a different Android image, stop the running emulator first. In the development container, pass the same image to both commands. Each image has its own app data.

```sh
image='system-images;android-36;google_apis_ps16k;x86_64'
sdkmanager "$image"
node containers/emulator.mjs "$image"
adb -e shell getconf PAGE_SIZE
```

Expect `16384` for this image. For Android 15 or 17 with 16 KB pages, replace `android-36` with `android-35` or `android-37.2`. For 4 KB pages, use one of the images below.

| Android | System image |
| --- | --- |
| 17 | `system-images;android-37.2;default;x86_64` |
| 16 | `system-images;android-36;google_apis;x86_64` |
| 15 | `system-images;android-35;default;x86_64` |
| 14 | `system-images;android-34;default;x86_64` |
| 13 | `system-images;android-33;default;x86_64` |
| 12L | `system-images;android-32;default;x86_64` |
| 12 | `system-images;android-31;default;x86_64` |
| 11 | `system-images;android-30;default;x86_64` |
| 10 | `system-images;android-29;default;x86_64` |
| 9 | `system-images;android-28;default;x86_64` |
| 8.1 | `system-images;android-27;default;x86_64` |
| 8 | `system-images;android-26;default;x86_64` |
| 7.1 | `system-images;android-25;default;x86_64` |
| 7 | `system-images;android-24;default;x86_64` |

On Android 7 through 9, check the page size with `adb -e shell 'grep -m 1 "^KernelPageSize:" /proc/self/smaps'`. If installation stalls on Android 7, stop it and run `adb -e install --no-streaming -r path/to/app-release.apk`.

### Test the arm64 build

On the Android 16 Google APIs x86_64 image, check that `adb -e shell getprop ro.product.cpu.abilist64` includes `arm64-v8a`. From an example's directory in the container, build an arm64-only APK and let Android extract its libraries at install time.

```sh
npx expo prebuild --platform android --no-clean --no-install
cd android
nice -n 10 ./gradlew --max-workers 1 -PreactNativeArchitectures=arm64-v8a \
  -Pexpo.useLegacyPackaging=true :app:assembleRelease
adb -e install --no-streaming -r app/build/outputs/apk/release/app-release.apk
```

Run the same UI tests. This exercises arm64 through the emulator's native bridge. Keep both build flags. Without extraction, React Native can look in `lib/x86_64` even in an arm64-only APK. Forcing `--abi arm64-v8a` on the regular APK can mix arm64 and x86_64 libraries.

## Exercise the iOS apps

To check the Rust libraries in the Linux development container, run these commands from the repository root. They verify the device and simulator targets, minimum iOS version and exported functions for both examples. Running the apps still requires Xcode.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
rustup component add llvm-tools-preview
nice -n 10 npm run check:ios-libs
```

After [setting up the simulator](README.md#run-on-ios), stop Metro. Use a fresh iPhone simulator with the Xcode command line tools, CocoaPods and the `xcodeproj` Ruby gem installed. From the repository root, run one test at a time.

```sh
bash scripts/test-ios.sh counter release
bash scripts/test-ios.sh todo release
bash scripts/test-ios.sh counter expo-go
bash scripts/test-ios.sh todo expo-go
bash scripts/test-ios.sh catima release
bash scripts/test-ios.sh catima expo-go
```

Start with an empty ToDo list and an empty Catima wallet. XCUITest checks the counter buttons, task persistence and QR code presentation after restarting Catima.

Local runs attach screenshots to the test results under `target/ios/`. Set `OXIDE_IOS_SCREENSHOTS=0` to skip them or `OXIDE_IOS_SCREENSHOTS=export` to extract the PNGs and verify the QR code in the Catima presentation screenshot. Pull requests keep the release screenshots for one day in the iOS workflow's artifacts.

On pull requests, the iOS workflow installs the npm package and crate built from the proposed changes into Catima. On `main` it uses Catima's pinned releases.

To test a [template](README.md#create-an-app), generate it in `target/OxideForm` or `target/OxideNotes` and install its dependencies. Run `bash scripts/test-ios.sh form expo-go` and `bash scripts/test-ios.sh form release`. Use `notes` in place of `form` for the multiline editor. The iOS workflow generates both apps from the package archives.

## Share a change

For bugs, include reproduction steps, expected and actual behavior, OS version, CPU architecture and whether the issue affects Expo Go or a release build. Remove personal data from logs and screenshots.

For pull requests, describe the user-visible change and how you verified it. Include a regression test for a bug fix or a short recording for a UI change.

Maintainers can follow the [publishing guide](docs/PUBLISHING.md) to check the npm package and Rust crate before tagging a release.
