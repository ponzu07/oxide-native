use oxide_native::prelude::*;

type State = [String; 3];
type Msg = (usize, String);

fn update(state: &mut State, (index, value): Msg) {
    state[index] = value;
}

fn view(state: &State) -> View<Msg> {
    col([
        identifier_input(&state[0], "会員番号", "例 0012-AB", |s| (0, s)),
        input(&state[1], "店名", |s| (1, s)),
        identifier_input(&state[2], "商品コード", "例 0012-AB", |s| {
            (2, s.to_ascii_uppercase())
        })
        .bold()
        .on_submit((2, state[2].trim().to_owned())),
        button("商品コードを消去", (2, String::new())).disabled(state[2].is_empty()),
    ])
}

oxide_native::app!(State, update, view);
