use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    member: String,
    mail: String,
    locked: bool,
}

#[derive(Clone)]
enum Msg {
    Member(String),
    Mail(String),
    Lock,
}

fn update(s: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Member(value) => s.member = value,
        Msg::Mail(value) => s.mail = value,
        Msg::Lock => {
            s.locked = !s.locked;
            return Update::Render;
        }
    }
    Update::Draft
}

fn view(s: &State) -> View<Msg> {
    scroll([
        text("Badge").bold(),
        identifier_input(&s.member, "Number", "000123", Msg::Member)
            .keyboard_type(KeyboardType::NumberPad)
            .max_length(6)
            .focus_next(),
        input(&s.mail, "Mail", Msg::Mail)
            .accessibility_label("Mail")
            .keyboard_type(KeyboardType::EmailAddress)
            .disabled(s.locked),
        button(if s.locked { "Unlock" } else { "Lock" }, Msg::Lock),
    ])
    .stretch()
    .gap(14.)
    .padding(18.)
}

oxide_native::app!(State, update, view);
