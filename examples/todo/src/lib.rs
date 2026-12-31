use oxide_native::prelude::*;

type State = (String, String);

#[derive(Clone)]
enum Action {
    Save,
    Status(String),
}

fn update(state: &mut State, action: Action) -> Update {
    match action {
        Action::Save => {
            state.0 = "000314159".into();
            Update::Render
        }
        Action::Status(label) => {
            state.1 = label;
            Update::ViewOnly
        }
    }
}

fn view(state: &State) -> View<Action> {
    col([
        text(if state.0.is_empty() {
            "Empty".to_owned()
        } else {
            format!("Note {}", state.0)
        })
        .size(24.0),
        text(&state.1).size(20.0),
        button("Save note", Action::Save),
    ])
    .padding(24.0)
    .gap(16.0)
    .on_message(|label| Some(Action::Status(label.to_owned())))
}

fn persist(state: &State) -> &String {
    &state.0
}

fn restore(saved: String) -> State {
    (saved, "Restored from SQLite".into())
}

oxide_native::app!(State, update, view, persist, restore);
