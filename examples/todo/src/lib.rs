use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

const NAMES: [&str; 11] = [
    "Family", "Given", "Company", "Country", "State", "City",
    "Street", "Floor", "Apartment", "Delivery", "Memo",
];

#[derive(Default, Serialize, Deserialize)]
struct State {
    values: [String; 11],
    first: bool,
}

#[derive(Clone)]
enum Msg {
    Value(usize, String),
    First,
}

fn update(state: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Value(index, value) => {
            state.values[index] = value;
            Update::Draft
        }
        Msg::First => {
            state.first = true;
            Update::Render
        }
    }
}

fn view(s: &State) -> View<Msg> {
    scroll(NAMES.iter().enumerate().map(|(index, name)| {
        let field = input(&s.values[index], name, move |v| Msg::Value(index, v))
            .accessibility_label(name)
            .auto_focus(index == 0 && s.first)
            .max_length(24)
            .disabled(index == 7);
        let field = if index + 1 == NAMES.len() {
            field.on_submit(Msg::First)
        } else {
            field.focus_next()
        };
        col([text(format!("Entry {} / 11", index + 1)).bold(), field])
            .key(index as u32 + 1)
            .stretch()
            .gap(10.)
            .padding(10.)
    }))
    .scroll_key(7)
    .stretch()
    .padding(18.)
    .gap(14.)
}

oxide_native::app!(State, update, view);
