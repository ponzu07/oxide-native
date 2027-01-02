use oxide_native::prelude::*;

type State = [String; 3];
type Msg = (usize, String);

fn update(state: &mut State, (index, value): Msg) {
    state[index] = value;
}

fn number(value: &str, label: &str, uppercase: bool) -> View<String> {
    identifier_input(value, label, "例 0012-AB", move |value| {
        if uppercase {
            value.to_ascii_uppercase()
        } else {
            value
        }
    })
}

fn view(state: &State) -> View<Msg> {
    col([
        number(&state[0], "会員番号", false).map(|s| (0, s)),
        input(&state[1], "店名", |s| (1, s)),
        number(&state[2], "商品コード", true)
            .bold()
            .on_submit(state[2].trim().to_owned())
            .map(|s| (2, s)),
        button("商品コードを消去", (2, String::new())).disabled(state[2].is_empty()),
        identifier_input("000012", "　 ", "控え番号", |s| (0, s)).disabled(true),
    ])
}

oxide_native::app!(State, update, view);
