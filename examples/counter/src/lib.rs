use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    count: i32,
}

#[derive(Clone)]
enum Msg {
    Add,
    Sub,
}

fn update(s: &mut State, msg: Msg) {
    match msg {
        Msg::Add => s.count += 1,
        Msg::Sub => s.count -= 1,
    }
}

fn view(s: &State) -> View<Msg> {
    col([
        text(s.count).size(48.0),
        row([button("-", Msg::Sub), button("+", Msg::Add)]).gap(12.0),
    ])
    .padding(24.0)
}

oxide_native::app!(State, update, view);

#[cfg(test)]
mod tests;
