use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct Note {
    title: String,
    body: String,
}

impl Note {
    fn is_empty(&self) -> bool {
        self.title.trim().is_empty() && self.body.trim().is_empty()
    }
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    note: Note,
    reading: bool,
}

#[derive(Clone)]
enum Msg {
    Title(String),
    Body(String),
    Read,
    Edit,
    ConfirmClear,
    Clear,
}

fn update(state: &mut State, msg: Msg) -> Response {
    let empty = state.note.is_empty();
    match msg {
        Msg::Title(title) => state.note.title = title,
        Msg::Body(body) => state.note.body = body,
        Msg::Read => {
            state.reading = !empty;
            return Update::ViewOnly.into();
        }
        Msg::Edit => {
            state.reading = false;
            return Update::ViewOnly.into();
        }
        Msg::ConfirmClear => return Update::ViewOnly.send("confirm-clear"),
        Msg::Clear => {
            *state = State::default();
            return Update::Render.into();
        }
    }
    if empty == state.note.is_empty() {
        Update::Draft.into()
    } else {
        Update::Render.into()
    }
}

const INK: u32 = 0xff222b45;
const BLUE: u32 = 0xff334fa3;

fn field(input: View<Msg>) -> View<Msg> {
    input
        .background(0xffeff3fb)
        .radius(12.)
        .padding(14.)
        .color(INK)
}

fn view(state: &State) -> View<Msg> {
    let note = &state.note;
    if state.reading {
        let title = note.title.trim();
        return col([
            row([
                text(if title.is_empty() { "Untitled" } else { title })
                    .heading()
                    .grow()
                    .max_lines(2)
                    .size(26.)
                    .align_start()
                    .bold()
                    .color(INK),
                button("Edit", Msg::Edit).padding(12.).background(BLUE),
            ])
            .gap(12.),
            scroll([text(&note.body)
                .selectable()
                .align_start()
                .size(18.)
                .color(INK)])
            .stretch()
            .grow(),
            button("Clear note", Msg::ConfirmClear)
                .background(0xff902638)
                .padding(12.),
        ])
        .stretch()
        .grow()
        .padding(24.)
        .gap(14.)
        .on_back(Msg::Edit)
        .on_message(|value| (value == "clear").then_some(Msg::Clear));
    }
    scroll([
        text("Notebook")
            .heading()
            .align_start()
            .bold()
            .size(26.)
            .color(INK),
        text("Autosaves on this device")
            .align_start()
            .size(15.)
            .color(0xff455777),
        field(
            input(&note.title, "Title", Msg::Title)
                .accessibility_label("Title")
                .focus_next(),
        ),
        field(text_area(&note.body, "Write a note", Msg::Body).accessibility_label("Body")),
        button("Read", Msg::Read)
            .background(BLUE)
            .disabled(note.is_empty()),
    ])
    .stretch()
    .padding(24.)
    .gap(14.)
}

fn persist(state: &State) -> &Note {
    &state.note
}

fn restore(note: Note) -> State {
    State {
        note,
        reading: false,
    }
}

oxide_native::app!(State, update, view, persist, restore);

#[test]
fn restore_reopens_the_editor_with_blank_lines_intact() {
    let mut state = State::default();
    let body = "Day 1\n\nDay 2";
    update(&mut state, Msg::Body(body.into()));
    update(&mut state, Msg::Read);
    assert!(state.reading);
    assert_eq!(persist(&state).body, body);
    let reopened = restore(state.note);
    assert!(!reopened.reading);
    assert_eq!(reopened.note.body, body);
}
