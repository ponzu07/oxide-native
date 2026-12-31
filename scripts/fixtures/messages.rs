use oxide_native::prelude::*;

type State = (String, String);

#[derive(Clone)]
enum Msg {
    Type(String),
    Schedule(String),
    Confirm,
    Ask,
}

fn update(s: &mut State, msg: Msg) -> Response {
    match msg {
        Msg::Type(value) => {
            s.0 = value;
            Update::Draft.into()
        }
        Msg::Schedule(value) => {
            s.1 = value;
            Update::Render.into()
        }
        Msg::Confirm => {
            s.1.push_str("を確定");
            Update::Render.into()
        }
        Msg::Ask => Update::ViewOnly.send(format!("確認/{}/{}", s.0, s.1)),
    }
}

fn view(s: &State) -> View<Msg> {
    col([
        text(&s.1),
        input(&s.0, "メモ", Msg::Type),
        button("控えを作成", Msg::Schedule(format!("{}の控え", s.1))),
        button("確定", Msg::Confirm)
            .accessibility_label("予定を確定")
            .disabled(s.1 == "締切"),
        button("予定を確認", Msg::Ask),
    ])
    .on_message(|s| {
        s.strip_prefix("予定/")
            .map(|value| Msg::Schedule(value.into()))
    })
}

fn persist(s: &State) -> &String {
    &s.1
}

fn restore(saved: String) -> State {
    (String::new(), saved)
}

oxide_native::app!(State, update, view, persist, restore);
