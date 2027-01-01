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
                text(&state.number).selectable().bold().size(28.),
                text(state.note.trim()),
            ])
            .gap(12.)
            .padding(24.)
            .radius(18.)
            .background(0xffcff6ec),
            button("Edit", Msg::Edit).background(ACCENT),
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
                .on_focus_change(Msg::NumberFocus)
                .focus_next(),
                number_missing.then_some("Enter a card number"),
            ),
            field(
                input(&state.note, "Optional note", Msg::Note)
                    .accessibility_label("Note")
                    .on_submit(Msg::Preview),
            ),
            button("Preview", Msg::Preview)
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
