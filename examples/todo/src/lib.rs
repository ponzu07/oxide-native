use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    fields: [String; 5],
    swapped: bool,
}

#[derive(Clone)]
enum Msg {
    Value(usize, String),
    Swap,
}

fn update(state: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Value(index, value) => {
            state.fields[index] = value;
            Update::Draft
        }
        Msg::Swap => {
            state.swapped = !state.swapped;
            Update::Render
        }
    }
}

fn view(s: &State) -> View<Msg> {
    use KeyboardType::*;
    let kinds = if s.swapped {
        [DecimalPad, NumberPad, Default, Url, EmailAddress]
    } else {
        [NumberPad, DecimalPad, PhonePad, EmailAddress, Url]
    };
    let labels = ["Member", "Amount", "Phone", "Mail", "Site"];
    let field = |i: usize| {
        let callback = move |v| Msg::Value(i, v);
        let item = if i == 0 {
            identifier_input(&s.fields[i], labels[i], "001234", callback).max_length(6)
        } else {
            input(&s.fields[i], labels[i], callback).accessibility_label(labels[i])
        };
        item.keyboard_type(kinds[i]).focus_next()
    };
    scroll([
        text("Contact").size(24.).bold(),
        field(0),
        field(1),
        field(2),
        field(3),
        field(4),
        button(if s.swapped { "Undo" } else { "Switch" }, Msg::Swap),
    ])
    .stretch().padding(24.).gap(12.)
}

oxide_native::app!(State, update, view);
