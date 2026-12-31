use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    name: String,
    number: String,
    memo: String,
    locked: bool,
    events: String,
}

#[derive(Clone)]
enum Msg {
    Name(String),
    Number(String),
    Memo(String),
    Events(String),
    Toggle,
    Replace(&'static str),
}

fn update(state: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Events(value) => {
            state.events = value;
            return Update::Render;
        }
        Msg::Name(value) => state.name = value,
        Msg::Number(value) => state.number = value,
        Msg::Memo(value) => state.memo = value,
        Msg::Replace(name) => {
            state.name = name.to_owned();
            return Update::Render;
        }
        Msg::Toggle => {
            state.locked = !state.locked;
            return Update::Render;
        }
    }
    Update::Draft
}

fn view(state: &State) -> View<Msg> {
    let action = if state.locked {
        "Edit number"
    } else {
        "Lock number"
    };
    scroll([
        text("Membership").size(24.).bold(),
        text("東京📚本店A🙂終").selectable(),
        text(format!("Sequence {}", state.events)).size(10.).single_line(Ellipsis::Start),
        input(&state.name, "Name", Msg::Name)
            .max_length(if state.locked { 4 } else { 8 })
            .accessibility_label("Name")
            .focus_next(),
        identifier_input(&state.number, "Number", "Example 0012", Msg::Number)
            .focus_next()
            .max_length(6)
            .disabled(state.locked),
        text_area(&state.memo, "Memo", Msg::Memo)
            .accessibility_label("Memo")
            .max_length(16),
        button(action, Msg::Toggle),
        row([
            button("Saved name", Msg::Replace("東京📚駅前図書館")).grow(),
            button("Clear name", Msg::Replace("")).grow(),
        ]).stretch().gap(10.),
    ])
    .stretch()
    .gap(12.)
    .padding(24.)
    .on_message(|s| Some(Msg::Events(s.to_owned())))
}

oxide_native::app!(State, update, view);
