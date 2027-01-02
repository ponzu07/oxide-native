use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    name: String,
    number: String,
    note: String,
    preview: bool,
    #[serde(skip)]
    check_name: bool,
    #[serde(skip)]
    check_number: bool,
}

impl State {
    fn ready(&self) -> bool {
        !self.name.trim().is_empty() && !self.number.trim().is_empty()
    }

    fn missing(&self) -> (bool, bool) {
        (
            self.check_name && self.name.trim().is_empty(),
            self.check_number && self.number.trim().is_empty(),
        )
    }
}

#[derive(Clone)]
enum Msg {
    Name(String),
    NameFocus(bool),
    Number(String),
    NumberFocus(bool),
    Note(String),
    Preview,
    Edit,
}

fn update(state: &mut State, message: Msg) -> Update {
    let ready = state.ready();
    let missing = state.missing();
    match message {
        Msg::Name(value) => state.name = value,
        Msg::Number(value) => state.number = value,
        Msg::Note(value) => state.note = value,
        Msg::NameFocus(active) => state.check_name = !active,
        Msg::NumberFocus(active) => state.check_number = !active,
        Msg::Preview if !ready => {
            state.check_name = true;
            state.check_number = true;
        }
        Msg::Preview => {
            state.preview = true;
            return Update::Render;
        }
        Msg::Edit => {
            state.preview = false;
            return Update::Render;
        }
    }
    if ready == state.ready() && missing == state.missing() {
        Update::Draft
    } else {
        Update::ViewOnly
    }
}

const INK: u32 = 0xff162e3a;
const ACCENT: u32 = 0xff006b59;

fn field(input: View<Msg>) -> View<Msg> {
    input
        .padding(14.)
        .radius(12.)
        .background(0xffedf4f4)
        .color(INK)
}

fn required(input: View<Msg>, error: Option<&str>) -> View<Msg> {
    let mut parts = vec![field(input)];
    if let Some(message) = error {
        parts.push(text(message).align_start().color(0xff9f2418));
    }
    col(parts).stretch().gap(6.)
}

fn view(state: &State) -> View<Msg> {
    let content = if state.preview {
        vec![
            col([
                text(state.name.trim()).heading().bold().size(22.),
                text(&state.number)
                    .test_id("saved-number")
                    .selectable()
                    .bold()
                    .size(28.),
                text(state.note.trim()),
            ])
            .gap(12.)
            .padding(24.)
            .radius(18.)
            .background(0xffcff6ec),
            button("Edit", Msg::Edit)
                .test_id("card-edit")
                .background(ACCENT),
        ]
    } else {
        let (name_missing, number_missing) = state.missing();
        vec![
            text("New card")
                .heading()
                .size(26.)
                .bold()
                .align_start()
                .color(INK),
            required(
                input(&state.name, "Card name", Msg::Name)
                    .accessibility_label("Card name")
                    .test_id("card-name")
                    .on_focus_change(Msg::NameFocus)
                    .focus_next(),
                name_missing.then_some("Enter a card name"),
            ),
            required(
                identifier_input(
                    &state.number,
                    "Card number",
                    "Number, e.g. 0012-AB",
                    Msg::Number,
                )
                .test_id("card-number")
                .on_focus_change(Msg::NumberFocus)
                .focus_next(),
                number_missing.then_some("Enter a card number"),
            ),
            field(
                input(&state.note, "Optional note", Msg::Note)
                    .accessibility_label("Note")
                    .test_id("card-note")
                    .on_submit(Msg::Preview),
            ),
            button("Preview", Msg::Preview)
                .test_id("card-preview")
                .background(ACCENT)
                .disabled(!state.ready()),
        ]
    };
    let screen = scroll(content).stretch().gap(14.).padding(24.);
    if state.preview {
        screen.on_back(Msg::Edit)
    } else {
        screen
    }
}

oxide_native::app!(State, update, view);

#[test]
fn preview_requires_a_name_and_keeps_leading_zeros() {
    let mut state = State::default();
    update(&mut state, Msg::Number("0012-AB".into()));
    update(&mut state, Msg::Name(" ".into()));
    update(&mut state, Msg::Preview);
    assert!(!state.preview);
    update(&mut state, Msg::Name("Library".into()));
    update(&mut state, Msg::Preview);
    assert!(state.preview);
    update(&mut state, Msg::Edit);
    assert!(!state.preview);
    assert_eq!(state.number, "0012-AB");
}

#[test]
fn required_fields_wait_for_blur_or_submit() {
    let mut state = State::default();
    assert_eq!(state.missing(), (false, false));
    update(&mut state, Msg::NameFocus(true));
    update(&mut state, Msg::Name(" ".into()));
    assert_eq!(state.missing(), (false, false));
    update(&mut state, Msg::NameFocus(false));
    assert_eq!(state.missing(), (true, false));
    update(&mut state, Msg::NameFocus(true));
    assert_eq!(state.missing(), (false, false));
    update(&mut state, Msg::Preview);
    assert!(!state.preview);
    assert_eq!(state.missing(), (true, true));
    update(&mut state, Msg::Number("0000".into()));
    assert_eq!(state.missing(), (true, false));
}

#[test]
fn preview_and_edit_with_the_form_controls() -> Result<(), oxide_native::testing::LookupError> {
    use oxide_native::testing::find;

    let mut state = State::default();
    let fields = [
        ("card-name", "Library"),
        ("card-number", "000314159"),
        ("card-note", "Books"),
    ];
    let empty = view(&state);
    let preview = find(&empty, "card-preview")?;
    assert!(preview.accessibility().disabled);
    assert!(preview.tap().is_none());
    let number = find(&empty, "card-name")?
        .next_input()
        .expect("名前から番号へ");
    assert_eq!(number.test_id(), Some("card-number"));
    assert_eq!(number.accessibility().label, Some("Card number"));
    let note = number.next_input().expect("番号からメモへ");
    assert_eq!(note.test_id(), Some("card-note"));
    assert!(note.next_input().is_none());
    assert!(matches!(note.submit(), Some(Msg::Preview)));
    for (id, value) in fields {
        let change = find(&view(&state), id)?
            .change(value)
            .expect("編集できる欄");
        update(&mut state, change);
        assert_eq!(find(&view(&state), id)?.text(), Some(value), "{id}");
    }
    let form = view(&state);
    assert!(!find(&form, "card-preview")?.accessibility().disabled);
    let preview = find(&form, "card-preview")?.tap().expect("確認へ進む");
    update(&mut state, preview);
    let card = view(&state);
    assert_eq!(find(&card, "saved-number")?.text(), Some("000314159"));
    update(
        &mut state,
        find(&card, "card-edit")?.tap().expect("編集に戻る"),
    );
    let form = view(&state);
    for (id, value) in fields {
        assert_eq!(find(&form, id)?.text(), Some(value), "{id}");
    }
    Ok(())
}
