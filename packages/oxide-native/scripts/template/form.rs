use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    name: String,
    number: String,
    note: String,
    preview: bool,
}

impl State {
    fn ready(&self) -> bool {
        !self.name.trim().is_empty() && !self.number.trim().is_empty()
    }
}

#[derive(Clone)]
enum Msg {
    Name(String),
    Number(String),
    Note(String),
    Preview,
    Edit,
}

fn update(state: &mut State, message: Msg) -> Update {
    let ready = state.ready();
    match message {
        Msg::Name(value) => state.name = value,
        Msg::Number(value) => state.number = value,
        Msg::Note(value) => state.note = value,
        Msg::Preview => {
            state.preview = ready;
            return Update::Render;
        }
        Msg::Edit => {
            state.preview = false;
            return Update::Render;
        }
    }
    if ready == state.ready() {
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

fn view(state: &State) -> View<Msg> {
    let content = if state.preview {
        vec![
            col([
                text(state.name.trim()).bold().size(22.),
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
        vec![
            text("New card").size(26.).bold().align_start().color(INK),
            field(
                input(&state.name, "Card name", Msg::Name)
                    .accessibility_label("Card name")
                    .focus_next(),
            ),
            field(
                identifier_input(
                    &state.number,
                    "Card number",
                    "Number, e.g. 0012-AB",
                    Msg::Number,
                )
                .focus_next(),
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
