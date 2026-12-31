use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    shop: String,
    number: String,
    note: String,
    locked: bool,
}

#[derive(Clone)]
enum Msg {
    Shop(String),
    Number(String),
    Note(String),
    Lock,
    Review,
}

fn update(s: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Shop(value) => s.shop = value,
        Msg::Number(value) => s.number = value,
        Msg::Note(value) => s.note = value,
        Msg::Lock => {
            s.locked = !s.locked;
            return Update::Render;
        }
        Msg::Review => return Update::Render,
    }
    Update::Draft
}

fn view(s: &State) -> View<Msg> {
    scroll([
        text("Access").size(20.).bold(),
        input(&s.shop, "Shop", Msg::Shop).focus_next(),
        identifier_input(&s.number, "Member", "Example 0012", Msg::Number)
            .disabled(s.locked)
            .focus_next(),
        input(&s.note, "Note", Msg::Note),
        button(if s.locked { "Unlock" } else { "Lock" }, Msg::Lock),
        button("Review", Msg::Review),
        text(format!("Saved {} {} {}", s.shop, s.number, s.note)),
    ])
    .stretch()
    .gap(12.)
    .padding(20.)
}

oxide_native::app!(State, update, view);
