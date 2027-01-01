use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    name: String,
    number: String,
    memo: String,
    locked: bool,
}

#[derive(Clone)]
enum Msg {
    Name(String),
    Number(String),
    Memo(String),
    Toggle,
}

fn update(state: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Name(value) => state.name = value,
        Msg::Number(value) => state.number = value,
        Msg::Memo(value) => state.memo = value,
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
        input(&state.name, "Name", Msg::Name)
            .max_length(if state.locked { 4 } else { 8 })
            .accessibility_label("Name")
            .focus_next(),
        identifier_input(&state.number, "Number", "Example 0012", Msg::Number)
            .focus_next()
            .keyboard_type(KeyboardType::NumberPad)
            .max_length(6)
            .disabled(state.locked),
        text_area(&state.memo, "Memo", Msg::Memo)
            .accessibility_label("Memo")
            .max_length(16),
        button(action, Msg::Toggle),
    ])
    .stretch()
    .gap(12.)
    .padding(24.)
}

oxide_native::app!(State, update, view);
