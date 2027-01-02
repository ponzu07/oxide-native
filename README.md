# ![oxide-native - Build Android and iOS UIs in Rust](docs/assets/header.webp)

**English** | [日本語](README.ja.md)

Define views and handle input in Rust. Save a file to update a running app in **Expo Go**, then build the same Rust source for **Android and iOS**. React Native Fabric creates the native views. The app needs no React components.

[Create an app](#create-an-app) | [Install](#install-in-an-expo-app) | [iOS](#run-on-ios) | [Android](#run-the-counter) | [ToDo](#run-the-todo-app) | [Catima port](apps/catima/README.en.md) | [Watch the counter and ToDo demos (25s MP4)](docs/assets/demo.mp4?raw=true) | [Contribute](CONTRIBUTING.md)

[![Three taps set the count to 3. Changing the Rust font size from 48 to 96 enlarges the number without resetting it.](docs/assets/hot-reload.gif)](docs/assets/demo.mp4?raw=true)

*Recorded on an Android 16 emulator. The demo skips build time.*

## Create an app

With Node.js, npm and rustup installed, create a counter in a new or empty directory.

The new project pins both the npm package and the Rust crate to the version published under npm's `latest` tag.

```sh
npx oxide-native@latest init my-app
cd my-app
npm install
rustup target add wasm32-unknown-unknown
npm start
```

Open the QR code in Expo Go. Tap +, edit the font size in `src/lib.rs` and save. The count stays the same.

Append `--name "Reading List 📚"` to the first command to choose the name shown on the device. The directory, app ID and storage key stay the same.

Add `--icon ./logo.png` to copy a square PNG to `assets/icon.png`. Both Android and iOS builds use this copy for the app icon.

Use `--app-id org.example.notes` to set the same ID for Android and iOS. Use distinct IDs to install two apps with the same name on one device. If you omit the flag, change both example identifiers in `app.json` before distribution.

Run `npm test` in the new directory to check the Rust logic in `src/lib.rs` without a device or simulator.

Add a template option to the first command to try a different app.

| Option | Template | Try it |
| --- | --- | --- |
| `--template form` | [Card form](packages/oxide-native/scripts/template/form.rs) | Tap Next to check the card name and number as you go, then Done to preview. |
| `--template notes` | [Notebook](packages/oxide-native/scripts/template/notes.rs) | Write a few lines. Reopen the app to continue editing the [locally saved note](packages/oxide-native/scripts/template/notes.js). |
| `--template todo` | [ToDo](packages/oxide-native/scripts/template/todo.rs) | Add and rename a task, mark it done, then reopen the app to see the [saved list](packages/oxide-native/scripts/template/todo.js). |

Android demos (MP4) | [Fill in and edit a card (19s)](docs/assets/card-form.mp4?raw=true) | [Save a note, restart the app, and keep writing (21s)](docs/assets/notes.mp4?raw=true) | [Edit a task, mark one done and undo a deletion (20s)](docs/assets/tasks-template.mp4?raw=true)

<details>
<summary>Create an app and open it in Expo Go with Podman on x86_64 Linux</summary>

Run these commands from the repository root. Rust and Node.js run inside the container. The first command builds the development image, creates your app, and runs its tests.

```sh
containers/expo init ../my-app
containers/expo start ../my-app 192.168.1.20
```

The first command also accepts the templates above, `--name`, `--icon` and `--app-id`. Connect your phone and computer to the same trusted network and replace `192.168.1.20` with your computer's IPv4 address. Scan the QR code in Expo Go and edit `../my-app/src/lib.rs`. Press Ctrl+C to stop. Use the second command to start again.

If port 8081 is busy, append `--port 8082` to the start command.

After the first install, run `containers/expo doctor ../my-app` to check your Expo Go setup offline. It mounts the app read-only and skips the build.

Run `containers/expo test ../my-app` to rebuild and test offline. To resume an interrupted install or set up the cache after moving the app, run `containers/expo install ../my-app`.

</details>

<details>
<summary>Build a test APK with Podman on x86_64 Linux</summary>

After installing dependencies in a standalone template app, run this from the repository root. You can build without KVM.

```sh
containers/apk ../my-app ../my-app.apk
```

The first build downloads the Android SDK and build tools. To rebuild offline with the same dependencies and project path, choose a new output file and run `containers/apk ../my-app ../next.apk --offline`.

The command mounts your app read-only. It stops if the app already has an `android/` directory or the output path exists. The APK includes arm64 and x86_64 libraries and uses the template’s debug key. Use it for testing only.

</details>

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

**Experimental.** This project uses internal Fabric APIs in React Native 0.88.2 with Expo SDK 58. Testing covers [Android 7 through 17 emulators](CONTRIBUTING.md#exercise-the-android-apps) and the iOS Simulator. We also tested Japanese input and focus in ToDo on an Android 17 phone. Physical iOS devices are untested.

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
npm install --save-exact oxide-native@0.2.30
rustup target add wasm32-unknown-unknown
cargo init --lib --edition 2024
cargo add oxide-native@=0.2.30
cargo add serde --features derive
```

1. Set `crate-type = ["cdylib", "staticlib"]` under `[lib]` in `Cargo.toml`. To try the counter, copy [lib.rs and tests.rs](examples/counter/src) into the app's `src/` directory.
2. Add `"oxide-native"` to `expo.plugins` in [app.json](examples/counter/app.json). Set `main` in `package.json` to `index.js` and use the [counter entry point](examples/counter/index.js) to register your Rust app.
3. Run `npx oxide-native start --ios` or `npx oxide-native start --android` to build and launch Expo Go. To generate only `generated/app.mjs`, run `npx oxide-native build`.

Run `npx oxide-native doctor` from the app directory to check Rust and npm versions, Expo configuration and the WebAssembly target before building.

If you see a version warning, update the Rust crate and npm package to the same version. A build can succeed even when an older renderer cannot display a new input field.

Before a release, run `npx oxide-native doctor --platform android` or `npx oxide-native doctor --platform ios` to also check the Rust standard libraries and dependencies for the selected OS. Android checks arm64 and x86_64. iOS checks devices and the simulator matching your Node.js architecture.

The CLI rebuilds when you save Rust code, `Cargo.toml` or files embedded with `include_str!` or `include_bytes!` in the app or its local dependencies. If the first build fails, `start` waits for you to fix the Rust code and launches Expo when the build succeeds. The npm package includes [TypeScript declarations for registration and storage](packages/oxide-native/src/index.d.ts).

When a restored file has an older modification time, Cargo may reuse output built from a different version of that file. If the CLI detects this, it rebuilds in a temporary directory and leaves the file's timestamp unchanged.

[Watch the label and font size change, then keep counting through a failed build (23s MP4)](docs/assets/embedded-files.mp4?raw=true)

For release builds, install the [iOS targets](#run-on-ios) on a Mac or run `rustup target add aarch64-linux-android x86_64-linux-android` for Android. If the native project already exists, rerun `npx expo prebuild --platform ios --no-clean` or `npx expo prebuild --platform android --no-clean` to apply the plugin.

[Rust API reference](https://docs.rs/oxide-native/) | [Container setup and complete example](#run-the-counter)

### Membership numbers and product codes

Use `identifier_input` for codes such as `0012-AB`. It keeps leading zeros and disables autocorrection. On iOS, the keyboard opens with numbers and punctuation.

```rust
identifier_input(&s.number, "Member ID", "e.g. 0012-AB", Msg::Number).max_length(12)
```

Use `.max_length(12)` to limit typing and pasting. Limits count UTF-16 code units, so `A📚` uses three. Existing values stay intact. Set `.max_length(0)` to remove the limit.

For single-line fields, use `.keyboard_type(KeyboardType::NumberPad)` to request a numeric keypad. Other layouts include `DecimalPad`, `PhonePad`, `EmailAddress` and `Url`. For URLs, iOS shows a web address keyboard and Android uses a text keyboard with autocorrection off. Use `Default` to restore the field’s usual layout. Check the value in your app, as keyboards and pasted text vary by device.

Use `.test_id("card-number")` to find a control in UI tests even when its visible text or screen reader label changes. The [form template](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/form.rs) uses stable IDs for its inputs and buttons. Choose a unique ID within each screen and keep personal data out of it.

In Rust tests, [`testing::find`](https://docs.rs/oxide-native/latest/oxide_native/testing/fn.find.html) looks up a control by ID. Run `npm test` in a new form project to check that the card number keeps its leading zeros through preview and editing.

Use [`next_input()`](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Element.html#method.next_input) to follow the Next key and `test_id()` to check the destination. It skips read-only fields. The form template checks the order from name to number to note.

Use `find(&form, "card-preview")?.accessibility().disabled` to check whether the preview button is disabled. You can also check the [label, heading, checked and selected states](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Accessibility.html). Test spoken output with a screen reader on the device.

Give each field a unique, stable label for screen readers and a separate hint for empty fields. Validate the format in your app.

You can also name a regular text input with `.accessibility_label("Start date")`. Use `.focus_next()` to move to the next input in view order. If there are no more inputs, editing ends. Use `.on_submit(Msg::Save)` on a field that submits the form.

Use `search_input(&state.query, "Search", Msg::Query)` to filter as you type. It requests a Search key and keeps results visible on Android keyboards that support inline input. Add `.on_submit(Msg::Search)` to handle the key press.

Call `.disabled(true)` to keep an input’s value visible and prevent editing. `.focus_next()` skips disabled fields.

Use `.auto_focus(editing)` to start typing when a field appears with `editing` set to `true` or when it changes from `false` to `true`. Further renders leave the user's selection alone. If several editable fields request focus at once, the first one wins.

Use `.on_focus_change(Msg::Focus)` to receive `true` when a field gains focus and `false` when it loses focus. To [check required fields on blur](scripts/fixtures/focus.rs), keep the value from each edit. Removing or disabling the field can skip the blur event.

Use `text_area(&state.note, "Write a note", Msg::Note)` for multiline text. Each edit sends the entire string, including line breaks. Return inserts a newline unless you specify `.focus_next()` or `.on_submit(...)`.

### Display long text

The [notebook reader](packages/oxide-native/scripts/template/notes.rs) limits the title to two lines. Long-press the body to copy text. On iOS this copies the entire paragraph.

```rust
col([
    text(&note.title).max_lines(2),
    text(&note.body).selectable(),
])
```

Use `button(title, Msg::Open).max_lines(1)` to keep a button label on one line. Truncation preserves the accessibility label. Use `max_lines(0)` to remove the limit.

Use `button(title, Msg::Open).single_line(Ellipsis::Middle)` to keep both the store name and the branch at the end. For a path, `text(path).single_line(Ellipsis::Start)` keeps the file name visible when space is tight.

Buttons have 8 units of padding on each side. Use `.padding(0.)` to keep the previous spacing. Use `button(title, Msg::Open).padding(12.).padding_vertical(4.)` for 12 units on each side and 4 above and below. `padding_horizontal` changes just the sides. `padding` sets all four edges.

Use `text("Books").heading()` for a title that screen reader users can find by heading. Set the font size and weight separately.

Use `text("30 pt").accessibility_label("30 points")` to set a spoken label. The visible text and the text copied from a selectable paragraph stay `30 pt`. A blank label restores the default.

The full text stays in the view even when it spans more lines. Remove any private content before rendering.

### Follow the system color scheme

[Watch ToDo switch to dark mode while typing and keep the edit (16s MP4)](docs/assets/appearance.mp4?raw=true)

Set `expo.userInterfaceStyle` to `"automatic"` in `app.json`. For Android, run `npx expo install expo-system-ui` and rebuild the app. See [Expo's guide](https://docs.expo.dev/develop/user-interface/color-themes/).

```rust
use oxide_native::prelude::*;

fn update(_: &mut (), _: ()) {}

fn view(_: &(), scheme: ColorScheme) -> View<()> {
    let (ink, paper) = match scheme {
        ColorScheme::Light => (0xff172d34, 0xfff2f6f6),
        ColorScheme::Dark => (0xffe6f5f2, 0xff102120),
    };
    col([text("Books").color(ink)]).grow().background(paper)
}

oxide_native::app!((), update, themed = view);
```

When the system color scheme changes, the view renders with the current state. The [ToDo example](examples/todo/src/lib.rs) keeps the draft and filter. If the system has no preference, the view receives `ColorScheme::Light`.

Give the outermost column, row, or scroll view an opaque background to extend it into the safe area. The status bar text adjusts to the background.

The default input text and placeholder colors adapt to the field and parent backgrounds. An explicit text color takes precedence.

### Adapt to window size and font scale

Use `responsive = view` to redraw the current state when React Native reports a change in window size or font scale. [ToDo](examples/todo/src/lib.rs) moves Edit and Delete below the task title on narrow screens or when large text needs more space.

<p>
  <img src="docs/assets/draft-default.png" width="210" alt="Editing a task at the default size with Save and Cancel beside the text field">
  <img src="docs/assets/draft-200.png" width="210" alt="At 320 dp and 200% text, the draft and cursor stay in place with Save and Cancel below the field">
</p>

*The same draft on an Android 16 emulator before and after switching to a 320 dp window and 200% text.*

```rust
use oxide_native::prelude::*;

fn update(_: &mut (), _: ()) {}

fn view(_: &(), window: Window) -> View<()> {
    let actions = [button("Edit", ()), button("Delete", ())];
    if window.width < 360.0 || window.font_scale >= 1.5 {
        col(actions).stretch().gap(8.0)
    } else {
        row(actions).gap(16.0)
    }
}

oxide_native::app!((), update, responsive = view);
```

`width` and `height` use React Native's [window dimensions](https://reactnative.dev/docs/dimensions) and default to zero until available. The window also provides `color_scheme`. Let the OS scale text and use `font_scale` to choose a layout. Android reports the new font scale when you return to the app from Settings.

`keyboard_height` is the height reported by the [on-screen keyboard](https://reactnative.dev/docs/keyboard). It defaults to zero when the keyboard is hidden or events are unavailable. On iOS the layout also follows height changes while the keyboard stays open. When space is tight in landscape or while typing, ToDo hides the heading and scrolls the filters with the tasks. If the keyboard changes height or resizes the window while you type, you can finish a tap as long as the view and orientation stay the same.

Use `.disable_fullscreen_input()` on an Android input to keep nearby buttons visible while typing in landscape. Keyboards may ignore this request. It has no effect on iOS.

### Send messages from JavaScript

Update the date on launch and when [the app returns to the foreground](https://reactnative.dev/docs/appstate). Attach `.on_message()` to the root view in `src/lib.rs` and send strings from `index.js`.

```rust
use oxide_native::prelude::*;

fn update(date: &mut String, today: String) {
    *date = today;
}

fn view(date: &String) -> View<String> {
    text(date).on_message(|s| s.strip_prefix("date/").map(str::to_owned))
}

oxide_native::app!(String, update, view);
```

```js
const {AppState} = require('react-native');
const {register} = require('oxide-native');

register(__DEV__ ? require('./generated/app.mjs') : null, undefined, {
  subscribe(send) {
    const refresh = () => send('date/' + new Date().toLocaleDateString());
    refresh();
    return AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
  },
});
```

Return `None` to ignore a message. Return a cleanup function or a subscription with `remove()` from `subscribe` to stop listening on reload or remount.

### Open a confirmation dialog from Rust

Create a notebook with `--template notes`, write a note, then tap **Read** and **Clear note**. The [confirmation dialog](https://reactnative.dev/docs/alert) lets you keep the note or clear its saved title and text.

1. Return `Response` from the [Rust update function](packages/oxide-native/scripts/template/notes.rs). Use `Update::ViewOnly.send("confirm-clear")` to request confirmation or `Update::Render.into()` to update the screen and storage without sending a request.
2. Pass `onCommand(command, send)` in the third argument to [`register`](packages/oxide-native/scripts/template/notes.js). It runs after rendering and checking storage.
3. Call `send("clear")` when the user confirms. Only the reading screen handles this reply with `.on_message()`.

Reloading or remounting the app discards queued requests and replies to the previous screen.

### Display an image

Register a bundled asset by name in [the entry file](examples/todo/index.js). If the app has no storage, pass `undefined` as the second argument.

```js
register(__DEV__ ? require('./generated/app.mjs') : null, undefined, {
  images: {shop: require('./assets/shop.png')},
});
```

Use the same name in Rust. The image fits inside the given width and height without cropping. Omit the label for decorative images.

```rust
image("shop", 80, 60).accessibility_label("Station Books")
```

You can also register `{uri: photoUri}`. An unregistered name leaves the space and any label in place.

For a large collection, look up each image by name when building a view. The lookup runs synchronously, so fetch or prepare the photos beforehand. Use a new name in Rust when replacing a photo.

```js
register(app, storage, {images: name => photos.get(name)});
```

### Reuse a field across rows

Input callbacks can capture the row ID. To route several actions from a [reusable field](scripts/fixtures/identifiers.rs), use `.map()` on the view.

```rust
#[derive(Clone)]
enum Edit { Type(String), Save }

fn shops(names: &[String]) -> View<(usize, Edit)> {
    col(names.iter().enumerate().map(|(i, name)| {
        input(name, "Name", Edit::Type)
            .accessibility_label(format!("Shop {} name", i + 1))
            .on_submit(Edit::Save)
            .map(move |action| (i, action))
    }))
}
```

If users can [insert, remove or reorder rows](scripts/fixtures/rows.rs), identify each shop by a stable ID. Set the ID on the row or column to keep its input when the order changes. Keys must be unique among siblings.

```rust
row([input(name, "Name", move |value| (shop_id, value))]).key(shop_id)
```

## Run the counter

Use the full checkout so the Rust and JavaScript packages match. On x86_64 Linux with Podman and KVM, start a container from the repository root. The SDK, emulator and build tools stay in the container and its volumes. [Run the tests without KVM](CONTRIBUTING.md#run-the-checks) if you only need the toolchain.

```sh
git clone https://github.com/ponzu07/oxide-native.git
cd oxide-native
podman build -t localhost/oxide-native-dev containers
podman run --rm --init -it --name oxide-native-dev --cpus=3 --device=/dev/kvm \
  --security-opt label=disable -v "$PWD:/work" -v "$PWD/.git:/work/.git:ro" \
  -v oxide-native-sdk:/opt/android-sdk-linux -v oxide-native-gradle:/root/.gradle \
  -v "$PWD/containers/native-jobs.gradle:/root/.gradle/init.d/oxide-native.gradle:ro" \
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

Once Metro finishes bundling and the counter starts at 0, run these commands in a second terminal on the host. The first finds **+** on screen, taps it and checks that the count reaches 1.

```sh
podman exec oxide-native-dev nice -n 10 node examples/counter/test/android.mjs --increment
podman exec oxide-native-dev adb -e exec-out screencap -p > counter.png
```

Change `48.0` to `96.0` in [the Rust view](examples/counter/src/lib.rs) and save. After the rebuild, repeat the screenshot command. The number grows and the count stays at 1.

## Run the ToDo app

[Add and edit with the keyboard (14s MP4)](docs/assets/todo-submit.mp4?raw=true) | [Android screenshot](docs/assets/tasks.png) | [Rust source](examples/todo/src/lib.rs) | [SQLite storage](examples/todo/index.js)

In the [same container](#run-the-counter), stop Metro with Ctrl+C, then run the second example.

```sh
npm run todo -- --localhost --android --port 8081 --max-workers 1
```

Use the on-screen button or the keyboard's Return key to add or edit a task. You can scroll through the list, filter by completion and undo the last deletion. Task titles and completion status survive restarts. On hot reload or when Android recreates the screen, ToDo checks for changes to the stored tasks. It loads the updated list if it changed. Otherwise it keeps your draft, current filter and last deleted task.

Use `.on_submit(message)` on `input` or `identifier_input` to handle the keyboard’s Done action. In ToDo, pressing Return sends the same message as tapping the button.

```rust
input(&s.draft, "New task", Msg::Type).on_submit(Msg::Submit)
```

When an edit only copies the field's text into a draft, return `Update::Draft` to skip rebuilding the list and serializing saved data. [ToDo](examples/todo/src/lib.rs) returns `Update::ViewOnly` for filters and `Update::Render` when saved data can change. Sliding your finger away to cancel a tap leaves the draft uncommitted.

To resume typing after a restart, include the draft in the [data saved by Rust](packages/oxide-native/scripts/template/notes.rs) and set `saveOnEdit: true` in the [storage adapter](packages/oxide-native/scripts/template/notes.js). This compares the selected data on each edit, even when the screen stays the same.

If a write fails, you can free up space and return to the app to [retry the save](packages/oxide-native/README.md#save-data-between-launches). The retry uses the last value you tried to save. A new draft stays on screen until you commit it or enable saving on each edit. Keep the app running until it saves your changes.

ToDo groups tasks into pages of 100. Each page starts with 20 tasks. As you approach the end, `scroll(rows).on_end_reached(Msg::More)` tells Rust to send just the next 20 rows. Your draft stays in place when you change pages. Filters and storage cover the full list. [Measure how much data Rust sends](CONTRIBUTING.md#run-the-checks).

To switch storage locations during hot reload, pass the key used by your callbacks as the [storage adapter's `key`](packages/oxide-native/README.md#save-data-between-launches).

See the [emulator tests](CONTRIBUTING.md#exercise-the-android-apps) to try both examples from the terminal.

### Android Back

Use `.on_back(Msg::Cancel)` on the root view to handle Back in Rust. In ToDo, Back cancels an edit, then clears the filter. Omit the handler to let Android handle Back. Keep an on-screen button for the same action on iOS.

### Accessible buttons in a list

In [ToDo](examples/todo/src/lib.rs), each Delete button includes the task name in its screen reader label. To use these button methods, update both the Rust crate and the npm package to v0.2.4 or later.

```rust
button("Delete", Msg::Delete(index))
    .accessibility_label(format!("Delete {}", task.title))
```

Use `.checked(task.done)` to expose a checkbox and its state, or `.selected(active)` to mark the current filter. Calling `.disabled(true)` blocks touch, keyboard and screen reader activation. A disabled button dims its background and adjusts the text color if needed for contrast.

[Watch TalkBack follow the checkbox and filters (44s MP4, Japanese captions, no audio)](docs/assets/todo-talkback.mp4?raw=true)

## Catima Oxide

The [unofficial Catima port](apps/catima/README.en.md) is a loyalty card wallet built with the published 0.2.27 packages. Rust handles [card management](apps/catima/src/wallet.rs) and [layout](apps/catima/src/ui.rs). JavaScript and native modules handle the camera and SQLite.

<a href="apps/catima/docs/demo.mp4?raw=true">
  <img src="apps/catima/docs/dark.png" width="175" alt="Cards in dark mode">
  <img src="apps/catima/docs/detail.png" width="175" alt="Card balance and notes">
  <img src="apps/catima/docs/qr.png" width="175" alt="QR code at checkout">
</a>

[Android demo (34s MP4)](apps/catima/docs/demo.mp4?raw=true) | [Landscape demo (18s MP4)](apps/catima/docs/demo-wide.mp4?raw=true) | [Try the sample cards](apps/catima/README.en.md#try-the-sample-cards)

## Release build

Stop Metro with Ctrl+C. Run `npm run android` for the counter or `npm run android:todo` for ToDo in the container. Both APKs include arm64 and x86_64 libraries and use the example's debug signing key. You can also [test an arm64-only APK](CONTRIBUTING.md#test-the-arm64-build).

If you already generated an Android project with an older version of the plugin, run `npx expo prebuild --platform android --no-clean --no-install` from that example's directory before rebuilding.

## License

Copyright 2026 handakun. oxide-native is available under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE). The [Catima port](apps/catima/README.en.md) uses [GPL-3.0-or-later](apps/catima/LICENSE).
