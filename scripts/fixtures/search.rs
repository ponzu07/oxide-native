use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct State {
    query: String,
    searches: Vec<String>,
}

#[derive(Clone)]
enum Msg {
    Type(String),
    Search,
}

fn update(state: &mut State, msg: Msg) {
    match msg {
        Msg::Type(query) => state.query = query,
        Msg::Search => state.searches.push(state.query.clone()),
    }
}

fn view(state: &State) -> View<Msg> {
    let last = state.searches.last().map_or("", String::as_str);
    col([
        search_input(&state.query, "Find a card", Msg::Type)
            .accessibility_label("Search")
            .on_submit(Msg::Search),
        text(format!("{} / {last}", state.searches.len())),
    ])
    .stretch()
    .gap(8.)
    .padding(16.)
}

oxide_native::app!(State, update, view);
