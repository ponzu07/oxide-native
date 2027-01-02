# oxide-native

Run a Rust UI in Expo Go and build it for Android or iOS. This package provides the CLI, the Fabric renderer and the native bridge for the [Rust crate](https://github.com/ponzu07/oxide-native/tree/main/crates/oxide-native).

## Create an app

Start in a new or empty directory with Node.js, npm and rustup installed.

```sh
npx oxide-native@0.2.30 init my-app
cd my-app
npm install
rustup target add wasm32-unknown-unknown
npm start
```

Open the QR code in Expo Go and edit `src/lib.rs`.

Use `npx oxide-native@0.2.30 init my-app --name "Reading List 📚" --template notes` to set the display name. Changing the name leaves the package names, app ID and storage key untouched.

Add `--icon ./logo.png` to copy a square PNG into the project. Android and iOS use `assets/icon.png` for the app icon.

Add `--app-id org.example.notes` to `init` to set the Android application ID and iOS bundle ID. Use at least two dot-separated names. Start each with an ASCII letter and use only ASCII letters and digits. The notes and todo templates also use this ID for storage. If you omit the flag, replace both example identifiers in `app.json` before distribution.

Run `npm test` in the new directory to try the Rust test in `src/lib.rs`. No device or simulator is required.

Use `search_input(&state.query, "Search", Msg::Query)` to filter as you type. It requests a Search key and keeps results visible on Android keyboards that support inline input. Add `.on_submit(Msg::Search)` to handle the key press.

Use `.max_length(12)` to limit typing and pasting. Limits count UTF-16 code units, so `A📚` uses three. Existing values stay intact. Set `.max_length(0)` to remove the limit.

For single-line fields, use `.keyboard_type(KeyboardType::NumberPad)` to request a numeric keypad. Other layouts include `DecimalPad`, `PhonePad`, `EmailAddress` and `Url`. For URLs, iOS shows a web address keyboard and Android uses a text keyboard with autocorrection off. Use `Default` to restore the field’s usual layout. Check the value in your app, as keyboards and pasted text vary by device.

Use `.test_id("card-number")` to find a control in UI tests even when its visible text or screen reader label changes. The [form template](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/form.rs) uses stable IDs for its inputs and buttons. Choose a unique ID within each screen and keep personal data out of it.

In Rust tests, [`testing::find`](https://docs.rs/oxide-native/latest/oxide_native/testing/fn.find.html) looks up a control by ID. Run `npm test` in a new form project to check that the card number keeps its leading zeros through preview and editing.

Use [`next_input()`](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Element.html#method.next_input) to follow the Next key and `test_id()` to check the destination. It skips read-only fields. The form template checks the order from name to number to note.

Use `find(&form, "card-preview")?.accessibility().disabled` to check whether the preview button is disabled. You can also check the [label, heading, checked and selected states](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Accessibility.html). Test spoken output with a screen reader on the device.

Call `.disabled(true)` to keep an input’s value visible and prevent editing. `.focus_next()` skips disabled fields.

Use `.auto_focus(editing)` to start typing when a field appears with `editing` set to `true` or when it changes from `false` to `true`. Further renders leave the user's selection alone. If several editable fields request focus at once, the first one wins.

Use `.on_focus_change(Msg::Focus)` to receive `true` when a field gains focus and `false` when it loses focus. To [check required fields on blur](https://github.com/ponzu07/oxide-native/blob/main/scripts/fixtures/focus.rs), keep the value from each edit. Removing or disabling the field can skip the blur event.

For a card form that checks required fields as you move through them, use `npx oxide-native@0.2.30 init my-app --template form` for the first step. [View the Rust source](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/form.rs).

Use `--template notes` for a [multiline editor](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/notes.rs) that saves the title and body on the device with [Expo SQLite](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/notes.js).

Use `--template todo` for a [task list](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/todo.rs). Tap Edit to rename or delete a task. You can undo the last deletion before you add or rename another task or close the app. Only saved tasks and their completion status persist on the device.

In the reader, `text(&note.title).max_lines(2)` limits the heading to two lines. Long-press `text(&note.body).selectable()` to copy text. You can also limit a button label to one line with `button(title, Msg::Open).max_lines(1)`.

Use `text(path).single_line(Ellipsis::Start)` to show the end of a path or `button(title, Msg::Open).single_line(Ellipsis::Middle)` to keep both ends of a label.

Buttons have 8 units of padding on each side. Use `.padding(0.)` to keep the previous spacing. Use `button(title, Msg::Open).padding(12.).padding_vertical(4.)` for 12 units on each side and 4 above and below. `padding_horizontal` changes just the sides. `padding` sets all four edges.

Use `text("Books").heading()` for a title that screen reader users can find by heading. Set the font size and weight separately.

Use `text("30 pt").accessibility_label("30 points")` to set a spoken label. The visible text and the text copied from a selectable paragraph stay `30 pt`. A blank label restores the default.

## Add to an Expo app

For Expo SDK 58 and React Native 0.88.2, install matching versions of this package and the [Rust crate](https://crates.io/crates/oxide-native).

```sh
npm install --save-exact oxide-native@0.2.30
cargo add oxide-native@=0.2.30
```

Follow the [setup guide](https://github.com/ponzu07/oxide-native#install-in-an-expo-app) to configure the Rust library and platform targets.

Add `"oxide-native"` to [Expo's plugins](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/app.json) and register the app as in the [counter entry point](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/index.js). Run `npx oxide-native start --ios` or `npx oxide-native start --android` in the directory containing your app's Cargo.toml.

## Check your setup

Run `npx oxide-native doctor` in the app directory to check the npm and Rust versions, the Expo plugin and the WebAssembly target. The check runs offline and leaves lockfiles untouched. If Cargo cannot resolve dependencies locally, run `cargo fetch` first. Check dynamic Expo configurations manually.

Add `--platform android` to check Rust targets and dependencies for arm64 and x86_64, or `--platform ios` for devices and the simulator matching your Node.js architecture.

If you see a version warning, update the Rust crate and npm package to the same version. A build can succeed even when an older renderer cannot display a new input field.

## Membership numbers and product codes

Use [`identifier_input`](https://github.com/ponzu07/oxide-native#membership-numbers-and-product-codes) in Rust to keep leading zeros and disable autocorrection. On iOS, the keyboard opens with numbers and punctuation. Return ends editing.

Use `.on_submit(message)` on `input` or `identifier_input` to handle the keyboard's Done action in Rust. Moving focus to another field does not submit.

Use `.on_back(message)` on the root view to handle Android Back. Omit it to keep the default behavior.

Pass `{subscribe: send => AppState.addEventListener('change', send)}` as the third argument to `register` to send app state changes to the Rust screen. [Handle messages in Rust](https://github.com/ponzu07/oxide-native#send-messages-from-javascript).

Add `onCommand(command, send)` to the same object to [open a confirmation dialog from Rust](https://github.com/ponzu07/oxide-native#open-a-confirmation-dialog-from-rust). Call `send(value)` to reply to the screen that requested it.

## System color scheme

Use [`themed = view`](https://github.com/ponzu07/oxide-native#follow-the-system-color-scheme) in the Rust app to follow the device setting. Set `expo.userInterfaceStyle` to `"automatic"` and install `expo-system-ui` for Android.

Use [`responsive = view`](https://github.com/ponzu07/oxide-native#adapt-to-window-size-and-font-scale) to receive the color scheme, window dimensions, keyboard height and font scale together.

## Images

Pass `{images: {shop: require('./assets/shop.png')}}` as the third argument to [register](https://github.com/ponzu07/oxide-native#display-an-image). Use `image("shop", 80, 60)` in Rust. Add `.accessibility_label("Station Books")` to describe the image to screen readers.

For a large collection, pass `{images: name => photos.get(name)}`. Return a bundled asset, a source such as `{uri: photoUri}`, or `undefined` for a missing image. The lookup runs synchronously when building the view.

## Accessible buttons

The [ToDo example](https://github.com/ponzu07/oxide-native#accessible-buttons-in-a-list) shows how to give each action a distinct screen reader label and expose checkbox and selection states from Rust. Use `.disabled(true)` to prevent activation. The button dims its background and adjusts the text color for contrast.

## Hot reload

`oxide-native start` watches Rust files and Cargo manifests in the app and its local dependencies. It also rebuilds when you edit a file embedded with `include_str!` or `include_bytes!`. If the file is missing, adding it triggers a retry, even outside `src`. The last working build stays on screen while you fix compiler errors.

If Rust reports a source error on the first build, `start` waits for changes and launches Expo after the first successful build. The `build` command and CI runs exit on the first failure.

Saving a comment or undoing an edit can reuse the last two small WebAssembly builds while the server runs. If the generated JavaScript is unchanged, the CLI leaves it in place so Metro keeps the current screen.

When a restored file has an older modification time, Cargo may reuse output built from a different version of that file. If the CLI detects this, it rebuilds in a temporary directory and leaves the file's timestamp unchanged.

If the system runs out of file watchers, the CLI checks Rust inputs and affected Expo app directories twice a second. To reduce CPU usage, it checks dependencies in `node_modules` every 30 seconds.

## Save data between launches

Pass a [synchronous storage adapter](https://github.com/ponzu07/oxide-native/blob/main/examples/todo/index.js) as the second argument to `register`. Use the five-argument form of [`app!`](https://docs.rs/oxide-native/latest/oxide_native/macro.app.html) to choose which data to save.

- `read()` returns a JSON string or `null` for a new installation.
- `write(json)` runs when the selected data changes. Throw if the write fails.
- Set `saveOnEdit: true` to compare the selected data on every text change, including edits that return `Update::Draft` or `Update::ViewOnly`. Include the draft in the data selected by Rust.
- `onError(action, error)` receives `'read'` or `'write'`. A failed read at startup disables writes to protect existing data. The app retries failed writes on the next input or tap and when you leave or return to the app.

Set `key` to the storage identifier your callbacks use. Change it when you switch accounts or storage locations. Hot reload and screen recreation keep drafts when the key and saved contents match. If the saved data has changed, the app loads it from storage.

A retry reuses the JSON passed to the last failed write. A later save replaces it. With `saveOnEdit` off, typing a new draft leaves the pending JSON unchanged.

If the same key temporarily becomes unreadable, the app keeps the current screen and pauses writes. It checks the saved contents before retrying so it won’t overwrite a separate update or deletion. Unsaved changes are lost when the app process exits.

If a hot reload cannot restore unsaved edits, the current screen stays active. Save the changes and reload your code again.

Use `showStorageError(title, message)` from `oxide-native` in `onError` to notify the user. If the app is in the background, only the latest alert appears on return, even after hot reload. If the retry succeeds, the pending write alert is dismissed.

TypeScript declarations for `register`, `showStorageError`, `Storage` and `GeneratedApp` are included.

## Upgrading Android projects

Run `npx expo prebuild --platform android --no-clean` again after upgrading the plugin. In v0.2.1, changing the system font or display size keeps the current screen and unsaved input open. This does not save drafts across app restarts.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
