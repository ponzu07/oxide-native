use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    names: [String; 2],
    checked: [bool; 2],
    focused: Option<usize>,
    changes: u32,
    reversed: bool,
}

#[derive(Clone)]
enum Msg {
    Edit(usize, String),
    Focus(usize, bool),
    Reverse,
}

fn update(state: &mut State, event: Msg) -> Update {
    match event {
        Msg::Edit(id, value) => {
            state.names[id] = value;
            return Update::Draft;
        }
        Msg::Focus(id, active) => {
            state.focused = active.then_some(id);
            state.checked[id] = !active;
            state.changes += 1;
        }
        Msg::Reverse => state.reversed = !state.reversed,
    }
    Update::ViewOnly
}

fn shop(state: &State, id: usize) -> View<Msg> {
    let required = state.checked[id] && state.names[id].trim().is_empty();
    row([
        text(id + 1).size(18.),
        input(&state.names[id], "Name", move |s| Msg::Edit(id, s))
            .accessibility_label(format!("Shop {}", id + 1))
            .padding(12.)
            .radius(8.)
            .background(0xffedf1fd)
            .grow()
            .focus_next()
            .on_focus_change(move |active| Msg::Focus(id, active)),
        text(if required { "Required" } else { "" }),
    ])
    .gap(8.)
    .key(id as u32)
}

fn view(state: &State) -> View<Msg> {
    let [first, second] = if state.reversed { [1, 0] } else { [0, 1] };
    let status = match state.focused {
        Some(id) => format!("Editing {}", id + 1),
        None => "Ready".to_owned(),
    };
    col([
        row([
            button("Swap", Msg::Reverse).padding(12.),
            text(format!("{status} / {}", state.changes)).size(18.),
        ])
        .gap(16.),
        shop(state, first),
        shop(state, second),
    ])
    .grow()
    .stretch()
    .gap(12.)
    .padding(20.)
}

oxide_native::app!(State, update, view);
