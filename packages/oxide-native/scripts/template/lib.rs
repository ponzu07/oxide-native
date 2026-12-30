use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    count: i32,
}

#[derive(Clone)]
enum Msg {
    Change(i32),
    Reset,
}

fn update(state: &mut State, message: Msg) {
    match message {
        Msg::Change(step) => state.count = state.count.saturating_add(step),
        Msg::Reset => state.count = 0,
    }
}

fn view(state: &State) -> View<Msg> {
    col([
        text(state.count).size(48.0),
        row([
            button("-", Msg::Change(-1)).accessibility_label("Decrease"),
            button("+", Msg::Change(1)).accessibility_label("Increase"),
        ])
        .gap(12.0),
        button("Reset", Msg::Reset).disabled(state.count == 0),
    ])
    .gap(16.0)
    .padding(24.0)
}

oxide_native::app!(State, update, view);

#[test]
fn reset_clears_a_negative_count() {
    let mut state = State::default();
    update(&mut state, Msg::Change(-1));
    assert_eq!(state.count, -1);
    update(&mut state, Msg::Reset);
    assert_eq!(state.count, 0);
}
