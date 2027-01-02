# oxide-native

Define views and state transitions in Rust. The companion JavaScript package renders the views through React Native Fabric on Android and iOS.

To [create a starter app](https://github.com/ponzu07/oxide-native#create-an-app), run `npx oxide-native@0.2.30 init my-app`.

Add `--template form` to try [a card form that checks each required field on blur](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/form.rs). Use `.focus_next()` to move between fields and `.on_submit(message)` to submit the form.

Use `search_input(&state.query, "Search", Msg::Query)` to filter as you type. It requests a Search key and keeps results visible on Android keyboards that support inline input. Add `.on_submit(Msg::Search)` to handle the key press.

Use `.max_length(12)` to limit typing and pasting. Limits count UTF-16 code units, so `A📚` uses three. Existing values stay intact. Set `.max_length(0)` to remove the limit.

For single-line fields, use `.keyboard_type(KeyboardType::NumberPad)` to request a numeric keypad. Other layouts include `DecimalPad`, `PhonePad`, `EmailAddress` and `Url`. For URLs, iOS shows a web address keyboard and Android uses a text keyboard with autocorrection off. Use `Default` to restore the field’s usual layout. Check the value in your app, as keyboards and pasted text vary by device.

Use `.test_id("card-number")` to find a control in UI tests even when its visible text or screen reader label changes. The [form template](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/form.rs) uses stable IDs for its inputs and buttons. Choose a unique ID within each screen and keep personal data out of it.

In Rust tests, [`testing::find`](https://docs.rs/oxide-native/latest/oxide_native/testing/fn.find.html) looks up a control by ID. Run `npm test` in a new form project to check that the card number keeps its leading zeros through preview and editing.

Use [`next_input()`](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Element.html#method.next_input) to follow the Next key and `test_id()` to check the destination. It skips read-only fields. The form template checks the order from name to number to note.

Use `find(&form, "card-preview")?.accessibility().disabled` to check whether the preview button is disabled. You can also check the [label, heading, checked and selected states](https://docs.rs/oxide-native/latest/oxide_native/testing/struct.Accessibility.html). Test spoken output with a screen reader on the device.

Call `.disabled(true)` to keep an input’s value visible and prevent editing. `.focus_next()` skips disabled fields.

Use `.on_focus_change(Msg::Focus)` to receive `true` when a field gains focus and `false` when it loses focus. To [check required fields on blur](https://github.com/ponzu07/oxide-native/blob/main/scripts/fixtures/focus.rs), keep the value from each edit. Removing or disabling the field can skip the blur event.

Add `--template notes` to try [a multiline editor with local storage](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/notes.rs). In `text_area(&note.body, "Write a note", Msg::Body)`, Return inserts a newline unless you set `.focus_next()` or `.on_submit(message)`.

Use `text(&note.title).max_lines(2)` to display up to two lines. `button(title, Msg::Open).max_lines(1)` keeps the full accessibility label. Use `text(&note.body).selectable()` to enable copying the text.

Use `text(path).single_line(Ellipsis::Start)` to show the end of a path or `button(title, Msg::Open).single_line(Ellipsis::Middle)` to keep both ends of a label.

Buttons have 8 units of padding on each side. Use `.padding(0.)` to keep the previous spacing. Use `button(title, Msg::Open).padding(12.).padding_vertical(4.)` for 12 units on each side and 4 above and below. `padding_horizontal` changes just the sides. `padding` sets all four edges.

Use `text("Books").heading()` for a title that screen reader users can find by heading. Set the font size and weight separately.

Use `text("30 pt").accessibility_label("30 points")` to set a spoken label. The visible text and the text copied from a selectable paragraph stay `30 pt`. A blank label restores the default.

An input callback can capture its row ID. Use [`View::map`](https://docs.rs/oxide-native/latest/oxide_native/prelude/struct.View.html#method.map) to route edits, button actions and keyboard submissions from a reusable view to its parent.

To keep editing the same item after [reordering a list](https://github.com/ponzu07/oxide-native/blob/main/scripts/fixtures/rows.rs), give each row or column a stable `.key(id)` that is unique among its siblings.

Display a [registered image](https://github.com/ponzu07/oxide-native#display-an-image) with `image("shop", 80, 60).accessibility_label("Station Books")`. Omit the label for decorative images.

Install matching versions of this crate and the [npm package](https://www.npmjs.com/package/oxide-native) in your Expo app.

```sh
cargo add oxide-native@=0.2.30
npm install --save-exact oxide-native@0.2.30
```

See the [setup guide](https://github.com/ponzu07/oxide-native#install-in-an-expo-app) or try the [counter](https://github.com/ponzu07/oxide-native/tree/main/examples/counter) and [ToDo app](https://github.com/ponzu07/oxide-native/tree/main/examples/todo).

Set `crate-type = ["cdylib", "staticlib"]` in your app's `[lib]` section. The [counter source](https://github.com/ponzu07/oxide-native/blob/main/examples/counter/src/lib.rs) shows how to define state, handle events and export the app for both builds.

## Membership numbers and product codes

```rust
identifier_input(&s.number, "Member ID", "e.g. 0012-AB", Msg::Number)
```

`identifier_input` keeps leading zeros and disables autocorrection. Use a unique, stable screen reader label for each field. The hint can change. Validate the format in your app.

Chain `.on_submit(message)` on `input` or `identifier_input` to send a message when the user presses Done. See the [ToDo form](https://github.com/ponzu07/oxide-native/blob/main/examples/todo/src/lib.rs).

Use `.on_back(message)` on the root view to handle Android Back. Omit it to keep the default behavior.

Use `.on_message(handler)` on the root view to [receive strings from JavaScript](https://github.com/ponzu07/oxide-native#send-messages-from-javascript). Return `Some(message)` to update the app or `None` to ignore the value.

Return `Response` from the update function to [request confirmation](https://github.com/ponzu07/oxide-native#open-a-confirmation-dialog-from-rust) with `Update::ViewOnly.send("confirm-clear")`. Use `Update::Render.into()` for updates without a request.

Return `Update::Draft` when an edit only copies the input unchanged into a draft and leaves the rest of the screen unchanged. Return `Update::ViewOnly` for display changes such as filtering. Both skip the storage comparison by default. To include drafts in the comparison on every edit, select them for storage and set [`saveOnEdit: true`](https://github.com/ponzu07/oxide-native/blob/main/packages/oxide-native/scripts/template/notes.js). Use `Update::Render` or `()` to compare both screen and storage on each update.

Use `scroll(rows).on_end_reached(message)` to show more rows when the end is within one viewport. Keep a button for lists too short to scroll. Omit the handler once all rows are visible.

## System color scheme

Use `oxide_native::app!(State, update, themed = view)` to receive `ColorScheme::Light` or `ColorScheme::Dark` as the second argument to your view. See the [Expo setup and example](https://github.com/ponzu07/oxide-native#follow-the-system-color-scheme).

Use [`responsive = view`](https://github.com/ponzu07/oxide-native#adapt-to-window-size-and-font-scale) to receive a `Window` with the color scheme, dimensions, keyboard height and font scale.

## Accessible buttons

In the [ToDo example](https://github.com/ponzu07/oxide-native#accessible-buttons-in-a-list), `.accessibility_label(name)` identifies a button by its task, `.checked(done)` exposes the checkbox state and `.selected(active)` marks the current filter. The app controls the visible text and state. Use `.disabled(true)` to prevent activation. The button dims its background and adjusts the text color for contrast.

Licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
