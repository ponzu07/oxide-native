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
}

fn update(state: &mut State, msg: Msg) -> Update {
    let empty = state.note.is_empty();
    match msg {
        Msg::Title(title) => state.note.title = title,
        Msg::Body(body) => state.note.body = body,
        Msg::Read => {
            state.reading = !empty;
            return Update::ViewOnly;
        }
        Msg::Edit => {
            state.reading = false;
            return Update::ViewOnly;
        }
    }
    if empty == state.note.is_empty() {
        Update::Draft
    } else {
        Update::Render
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
        ])
        .stretch()
        .grow()
        .padding(24.)
        .gap(14.)
        .on_back(Msg::Edit);
    }
    scroll([
        text("Notebook").align_start().bold().size(26.).color(INK),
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
