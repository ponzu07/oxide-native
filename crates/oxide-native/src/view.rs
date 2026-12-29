/// 画面の要素を深さ優先で並べ、1から始まる通し番号で操作と更新の対象を指定する。
pub struct View<M>(Vec<Node<M>>);

struct Node<M> {
    kind: Kind<M>,
    style: Style,
}

enum Kind<M> {
    Column(usize),
    Row(usize),
    Scroll(usize, u32, Option<M>),
    Text(String),
    Button(String, M),
    Input {
        value: String,
        placeholder: String,
        identifier_label: Option<String>,
        changed: fn(String) -> M,
        submit: Option<M>,
    },
}

#[derive(PartialEq)]
struct Style {
    padding: f64,
    gap: f64,
    size: f64,
    extra: ExtraStyle,
}

#[derive(Copy, Clone, Default, PartialEq)]
enum Align {
    #[default]
    Default,
    Start,
    Stretch,
}

#[derive(Default, PartialEq)]
struct ExtraStyle {
    grow: bool,
    align: Align,
    color: Option<u32>,
    background: Option<u32>,
    radius: Option<f64>,
    strike: bool,
    bold: bool,
}

impl ExtraStyle {
    fn encode(&self, out: &mut Vec<f64>) {
        out.extend([
            u8::from(self.grow) as f64,
            self.align as u8 as f64,
            self.color.map_or(-1.0, f64::from),
            self.background.map_or(-1.0, f64::from),
            self.radius.unwrap_or(-1.0),
            u8::from(self.strike) as f64,
            u8::from(self.bold) as f64,
        ]);
    }
}

/// 子要素を縦に並べる。
pub fn col<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(Kind::Column, children)
}

/// 子要素を横に並べる。
pub fn row<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(Kind::Row, children)
}

/// 子要素を縦に並べ、スクロールできるようにする。
pub fn scroll<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(|count| Kind::Scroll(count, 0, None), children)
}

/// 値を文字列として表示する。
pub fn text<M>(value: impl ToString) -> View<M> {
    View::new(Kind::Text(value.to_string()))
}

/// タップが成立したらメッセージを送る。
pub fn button<M>(label: impl ToString, message: M) -> View<M> {
    View::new(Kind::Button(label.to_string(), message))
}

/// 1行の入力欄。編集のたびに欄全体の文字列をメッセージに変換する。
pub fn input<M>(
    value: impl ToString,
    placeholder: impl ToString,
    changed: fn(String) -> M,
) -> View<M> {
    View::new(Kind::Input {
        value: value.to_string(),
        placeholder: placeholder.to_string(),
        identifier_label: None,
        changed,
        submit: None,
    })
}

/// 会員番号や商品コードを先頭の0も含めて文字列で受け取る。
/// 数字以外も入力できる。iOSでは数字と記号のキーボードで始まり、改行キーで編集を終える。
///
/// `label`は読み上げと入力欄の識別に使う。欄ごとに異なる固定の名前を指定し、
/// 空欄に表示する入力例は`placeholder`に渡す。
///
/// ```
/// use oxide_native::prelude::*;
///
/// let field = identifier_input("0012-AB", "会員番号", "例 0001-XY", |value| value);
/// ```
pub fn identifier_input<M>(
    value: impl ToString,
    label: impl ToString,
    placeholder: impl ToString,
    changed: fn(String) -> M,
) -> View<M> {
    View::new(Kind::Input {
        value: value.to_string(),
        placeholder: placeholder.to_string(),
        identifier_label: Some(label.to_string()),
        changed,
        submit: None,
    })
}

impl<M> Node<M> {
    fn new(kind: Kind<M>) -> Self {
        Self {
            kind,
            style: Style {
                padding: 0.0,
                gap: 0.0,
                size: 16.0,
                extra: ExtraStyle::default(),
            },
        }
    }
}

impl<M> View<M> {
    fn new(kind: Kind<M>) -> Self {
        Self(vec![Node::new(kind)])
    }

    fn group(kind: fn(usize) -> Kind<M>, children: impl IntoIterator<Item = Self>) -> Self {
        let children = children.into_iter();
        let mut nodes = Vec::with_capacity(1 + children.size_hint().0);
        nodes.push(Node::new(kind(0)));
        let mut count = 0;
        for child in children {
            nodes.extend(child.0);
            count += 1;
        }
        nodes[0].kind = kind(count);
        Self(nodes)
    }

    /// [`input`]と[`identifier_input`]でキーボードの決定キーを押したときに送るメッセージ。
    /// 変換中の文字の確定や、別の欄への移動だけでは送らない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// enum Msg { Type(String), Add }
    /// let field = input("", "新しいタスク", Msg::Type).on_submit(Msg::Add);
    /// ```
    pub fn on_submit(mut self, message: M) -> Self {
        if let Kind::Input { submit, .. } = &mut self.0[0].kind {
            *submit = Some(message);
        }
        self
    }

    /// 上下左右の内側の余白を指定する。
    pub fn padding(mut self, padding: f64) -> Self {
        self.0[0].style.padding = padding;
        self
    }

    /// 隣り合う子要素の間隔を指定する。
    pub fn gap(mut self, gap: f64) -> Self {
        self.0[0].style.gap = gap;
        self
    }

    /// 文字サイズを指定する。初期値は16。
    pub fn size(mut self, size: f64) -> Self {
        self.0[0].style.size = size;
        self
    }

    /// 親の配置方向に空いている領域を使う。
    pub fn grow(mut self) -> Self {
        self.0[0].style.extra.grow = true;
        self
    }

    /// 値が変わると一覧を先頭から表示する。
    pub fn scroll_key(mut self, key: u32) -> Self {
        if let Kind::Scroll(_, current, _) = &mut self.0[0].kind {
            *current = key;
        }
        self
    }

    /// [`scroll`]で末尾までの距離が表示領域の高さ以下になったときに送るメッセージ。
    /// 同じ高さの一覧で末尾付近に留まっている間は繰り返さない。
    /// スクロールできない短い一覧には、続きの表示用にボタンも用意する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// #[derive(Clone)]
    /// enum Msg { More }
    /// let list = scroll([text("図書館"), button("さらに表示", Msg::More)])
    ///     .on_end_reached(Msg::More);
    /// ```
    pub fn on_end_reached(mut self, message: M) -> Self {
        if let Kind::Scroll(_, _, end) = &mut self.0[0].kind {
            *end = Some(message);
        }
        self
    }

    /// 縦並びの子要素や文字を左に、横並びの子要素を上に揃える。
    pub fn align_start(mut self) -> Self {
        self.0[0].style.extra.align = Align::Start;
        self
    }

    /// 配置方向と直交する方向に子要素を伸ばす。
    pub fn stretch(mut self) -> Self {
        self.0[0].style.extra.align = Align::Stretch;
        self
    }

    /// 文字色を0xAARRGGBBで指定する。
    pub fn color(mut self, argb: u32) -> Self {
        self.0[0].style.extra.color = Some(argb);
        self
    }

    /// 背景色を0xAARRGGBBで指定する。
    pub fn background(mut self, argb: u32) -> Self {
        self.0[0].style.extra.background = Some(argb);
        self
    }

    /// 背景の角の半径を指定する。
    pub fn radius(mut self, radius: f64) -> Self {
        self.0[0].style.extra.radius = Some(radius);
        self
    }

    /// 文字に取り消し線を引く。
    pub fn strike(mut self) -> Self {
        self.0[0].style.extra.strike = true;
        self
    }

    /// 文字を太字にする。
    pub fn bold(mut self) -> Self {
        self.0[0].style.extra.bold = true;
        self
    }

    pub(crate) fn message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Button(_, msg) => Some(msg),
            _ => None,
        }
    }

    pub(crate) fn submit_message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Input { submit, .. } => submit.as_ref(),
            _ => None,
        }
    }

    pub(crate) fn end_message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Scroll(_, _, end) => end.as_ref(),
            _ => None,
        }
    }

    pub(crate) fn change(&mut self, id: u32, edited: &str) -> Option<M> {
        let node = self.0.get_mut(id.checked_sub(1)? as usize)?;
        let Kind::Input { value, changed, .. } = &mut node.kind else {
            return None;
        };
        // 端末では既に書き替わっている。変換中の文字を再送しないよう編集後の値と比較する。
        edited.clone_into(value);
        Some(changed(value.clone()))
    }

    pub(crate) fn encode(&self, previous: Option<&Self>, out: &mut Vec<f64>) {
        out.clear();
        if let Some(old) = previous {
            if self.text_changes(old, out) {
                return;
            }
            // 途中で構造の変化を検出した場合は、書き出し済みの文字の変更を捨てる。
            out.clear();
        }

        out.push(1.0);
        for (index, node) in self.0.iter().enumerate() {
            let kind = match &node.kind {
                Kind::Column(_) => 1.0,
                Kind::Row(_) => 2.0,
                Kind::Text(_) => 3.0,
                Kind::Button(..) => 4.0,
                Kind::Scroll(_, _, Some(_)) => 26.0,
                Kind::Scroll(_, _, None) => 6.0,
                Kind::Input {
                    identifier_label,
                    submit,
                    ..
                } => {
                    let field = if identifier_label.is_some() { 7.0 } else { 5.0 };
                    if submit.is_some() {
                        field + 20.0
                    } else {
                        field
                    }
                }
            };
            let style = &node.style;
            let extended = style.extra != ExtraStyle::default();
            out.extend([
                if extended { kind + 10.0 } else { kind },
                (index + 1) as f64,
                style.padding,
                style.gap,
                style.size,
            ]);
            if extended {
                style.extra.encode(out);
            }
            match &node.kind {
                Kind::Column(n) | Kind::Row(n) => out.push(*n as f64),
                Kind::Scroll(n, key, _) => out.extend([*key as f64, *n as f64]),
                Kind::Text(value) | Kind::Button(value, _) => encode_string(value, out),
                Kind::Input {
                    value,
                    placeholder,
                    identifier_label,
                    ..
                } => {
                    encode_string(value, out);
                    encode_string(placeholder, out);
                    if let Some(label) = identifier_label {
                        encode_string(label, out);
                    }
                }
            }
        }
    }

    fn text_changes(&self, old: &Self, out: &mut Vec<f64>) -> bool {
        if self.0.len() != old.0.len() {
            return false;
        }
        for (index, (new, old)) in self.0.iter().zip(&old.0).enumerate() {
            if new.style != old.style {
                return false;
            }
            let (operation, value) = match (&new.kind, &old.kind) {
                (Kind::Column(a), Kind::Column(b)) | (Kind::Row(a), Kind::Row(b)) if a == b => {
                    continue;
                }
                (Kind::Scroll(a, k, end), Kind::Scroll(b, l, old_end))
                    if a == b && k == l && end.is_some() == old_end.is_some() =>
                {
                    continue;
                }
                (Kind::Button(a, _), Kind::Button(b, _)) if a == b => continue,
                (Kind::Text(a), Kind::Text(b)) if a == b => continue,
                (Kind::Text(value), Kind::Text(_)) => (2.0, value),
                (
                    Kind::Input {
                        value,
                        placeholder,
                        identifier_label,
                        submit,
                        ..
                    },
                    Kind::Input {
                        value: old,
                        placeholder: hint,
                        identifier_label: old_label,
                        submit: old_submit,
                        ..
                    },
                ) if placeholder == hint
                    && identifier_label == old_label
                    && submit.is_some() == old_submit.is_some() =>
                {
                    if value == old {
                        continue;
                    }
                    (3.0, value)
                }
                _ => return false,
            };
            out.extend([operation, (index + 1) as f64]);
            encode_string(value, out);
        }
        true
    }
}

fn encode_string(value: &str, out: &mut Vec<f64>) {
    out.push(value.chars().count() as f64);
    out.extend(value.chars().map(|c| c as u32 as f64));
}
