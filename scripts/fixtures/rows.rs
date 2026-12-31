use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    values: [String; 3],
    extra: bool,
    reversed: bool,
}

#[derive(Clone)]
enum Msg {
    Edit(usize, String),
    Insert,
    Reverse,
}

fn update(state: &mut State, event: Msg) -> Update {
    match event {
        Msg::Edit(id, value) => {
            state.values[id] = value;
            return Update::Draft;
        }
        Msg::Insert => state.extra = !state.extra,
        Msg::Reverse => state.reversed = !state.reversed,
    }
    Update::ViewOnly
}

fn shop(id: usize, name: &str) -> View<Msg> {
    row([
        text(id + 1).size(18.),
        input(name, "Name", |s| s)
            .accessibility_label(format!("Shop {}", id + 1))
            .padding(12.)
            .radius(8.)
            .background(0xffedf1fd)
            .grow()
            .focus_next(),
    ])
    .gap(12.)
    .key(id as u32)
    .map(move |name| Msg::Edit(id, name))
}

fn view(state: &State) -> View<Msg> {
    let mut rows = vec![
        row([
            button(if state.extra { "Remove" } else { "Insert" }, Msg::Insert).padding(12.),
            button("Swap", Msg::Reverse).padding(12.),
        ])
        .gap(12.),
    ];
    if state.extra {
        rows.push(shop(0, &state.values[0]));
    }
    for id in if state.reversed { [2, 1] } else { [1, 2] } {
        rows.push(shop(id, &state.values[id]));
    }
    col(rows).grow().stretch().gap(12.).padding(20.)
}

oxide_native::app!(State, update, view);
