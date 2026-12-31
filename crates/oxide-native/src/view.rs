/// 画面の要素を深さ優先で並べ、1から始まる通し番号で操作と更新の対象を指定する。
pub struct View<M>(Vec<Node<M>>, Option<M>);

struct Node<M> {
    kind: Kind<M>,
    style: Style,
}

enum Kind<M> {
    Column(usize, Option<u32>),
    Row(usize, Option<u32>),
    Scroll(usize, u32, Option<M>),
    Text(String, TextOptions),
    Button(String, M, ButtonOptions),
    Input {
        value: String,
        placeholder: String,
        field: Field,
        changed: Box<dyn Fn(String) -> M + Send + Sync>,
        submit: Submit<M>,
    },
}

#[derive(PartialEq)]
enum Field {
    Text,
    Named(String),
    Identifier(String),
    Multiline(String),
}

enum Submit<M> {
    Blur,
    Message(M),
    Next,
}

impl<M> Submit<M> {
    fn code(&self) -> u8 {
        match self {
            Self::Blur => 0,
            Self::Message(_) => 20,
            Self::Next => 40,
        }
    }
}

#[derive(Default, PartialEq)]
struct TextOptions {
    selectable: bool,
    max_lines: u16,
}

#[derive(Default, PartialEq)]
struct ButtonOptions {
    label: String,
    checked: Option<bool>,
    selected: Option<bool>,
    disabled: bool,
}

impl ButtonOptions {
    fn is_plain(&self) -> bool {
        *self == Self::default()
    }

    fn name<'a>(&'a self, title: &'a str) -> &'a str {
        if self.label.is_empty() {
            title
        } else {
            &self.label
        }
    }

    fn encode(&self, out: &mut Vec<f64>) {
        let flag = |value: Option<bool>| value.map_or(-1., |value| u8::from(value) as f64);
        encode_string(&self.label, out);
        out.extend([
            flag(self.checked),
            flag(self.selected),
            u8::from(self.disabled) as f64,
        ]);
    }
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
    View::group(|n| Kind::Column(n, None), children)
}

/// 子要素を横に並べる。
pub fn row<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(|n| Kind::Row(n, None), children)
}

/// 子要素を縦に並べ、スクロールできるようにする。
pub fn scroll<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(|count| Kind::Scroll(count, 0, None), children)
}

/// 値を文字列として表示する。
pub fn text<M>(value: impl ToString) -> View<M> {
    View::new(Kind::Text(value.to_string(), TextOptions::default()))
}

/// タップが成立したらメッセージを送る。
pub fn button<M>(label: impl ToString, message: M) -> View<M> {
    View::new(Kind::Button(
        label.to_string(),
        message,
        ButtonOptions::default(),
    ))
}

/// 1行の入力欄。編集のたびに欄全体の文字列をメッセージに変換する。
/// 同じ入力欄を並べるときは、行を識別する値をクロージャに持たせられる。
///
/// ```
/// use oxide_native::prelude::*;
///
/// let names = ["本店", "支店"];
/// let form = col(names.iter().enumerate().map(|(i, name)| {
///     input(name, "店名", move |value| (i, value))
///         .accessibility_label(format!("店舗{}の名前", i + 1))
/// }));
/// ```
pub fn input<M>(
    value: impl ToString,
    placeholder: impl ToString,
    changed: impl Fn(String) -> M + Send + Sync + 'static,
) -> View<M> {
    View::new(Kind::Input {
        value: value.to_string(),
        placeholder: placeholder.to_string(),
        field: Field::Text,
        changed: Box::new(changed),
        submit: Submit::Blur,
    })
}

/// 複数行の入力欄。改行を含む全文を受け取る。
/// 標準では改行キーで行を追加する。[送信](View::on_submit)か[次に移動](View::focus_next)を指定すると改行キーの動作が変わる。
///
/// ```
/// use oxide_native::prelude::*;
/// let note = text_area("返却日\n金曜日", "メモを入力", |s| s).accessibility_label("メモ");
/// ```
pub fn text_area<M>(
    value: impl ToString,
    placeholder: impl ToString,
    changed: impl Fn(String) -> M + Send + Sync + 'static,
) -> View<M> {
    let placeholder = placeholder.to_string();
    View::new(Kind::Input {
        value: value.to_string(),
        field: Field::Multiline(placeholder.clone()),
        placeholder,
        changed: Box::new(changed),
        submit: Submit::Blur,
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
    changed: impl Fn(String) -> M + Send + Sync + 'static,
) -> View<M> {
    View::new(Kind::Input {
        value: value.to_string(),
        placeholder: placeholder.to_string(),
        field: Field::Identifier(label.to_string()),
        changed: Box::new(changed),
        submit: Submit::Blur,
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

    fn encode(&self, index: usize, out: &mut Vec<f64>) {
        let kind = match &self.kind {
            Kind::Column(_, None) => 1.0,
            Kind::Row(_, None) => 2.0,
            Kind::Column(_, Some(_)) => 62.0,
            Kind::Row(_, Some(_)) => 63.0,
            Kind::Text(_, options) if *options != TextOptions::default() => 61.0,
            Kind::Text(..) => 3.0,
            Kind::Button(_, _, options) if !options.is_plain() => 8.0,
            Kind::Button(..) => 4.0,
            Kind::Scroll(_, _, Some(_)) => 26.0,
            Kind::Scroll(_, _, None) => 6.0,
            Kind::Input { field, submit, .. } => {
                let code = match field {
                    Field::Text => 5,
                    Field::Identifier(_) => 7,
                    Field::Named(_) => 9,
                    Field::Multiline(_) => 60,
                };
                f64::from(code + submit.code())
            }
        };
        let style = &self.style;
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
        match &self.kind {
            Kind::Column(n, key) | Kind::Row(n, key) => {
                if let Some(id) = key {
                    out.push(f64::from(*id));
                }
                out.push(*n as f64);
            }
            Kind::Scroll(n, key, _) => out.extend([*key as f64, *n as f64]),
            Kind::Text(value, options) => {
                encode_string(value, out);
                if *options != TextOptions::default() {
                    out.extend([f64::from(options.selectable), f64::from(options.max_lines)]);
                }
            }
            Kind::Button(value, _, options) => {
                encode_string(value, out);
                if !options.is_plain() {
                    options.encode(out);
                }
            }
            Kind::Input {
                value,
                placeholder,
                field,
                ..
            } => {
                encode_string(value, out);
                encode_string(placeholder, out);
                if let Field::Identifier(label) | Field::Named(label) | Field::Multiline(label) =
                    field
                {
                    encode_string(label, out);
                }
            }
        }
    }
}

impl<M> View<M> {
    fn new(kind: Kind<M>) -> Self {
        Self(vec![Node::new(kind)], None)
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
        Self(nodes, None)
    }

    /// 部品ごとのメッセージを親画面のメッセージに変換する。
    /// ボタンや決定キーの値は画面を作るときに変換し、入力内容は編集のたびに変換する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// enum Action { Rename(String), Save }
    /// enum Msg { Shop(u32, Action) }
    ///
    /// fn editor(name: &str) -> View<Action> {
    ///     input(name, "店名", Action::Rename).on_submit(Action::Save)
    /// }
    ///
    /// let id = 42;
    /// let page = editor("本店").map(move |action| Msg::Shop(id, action));
    /// ```
    pub fn map<N>(self, convert: impl Fn(M) -> N + Clone + Send + Sync + 'static) -> View<N>
    where
        M: 'static,
    {
        let nodes = self
            .0
            .into_iter()
            .map(|Node { kind, style }| {
                let kind = match kind {
                    Kind::Column(n, key) => Kind::Column(n, key),
                    Kind::Row(n, key) => Kind::Row(n, key),
                    Kind::Scroll(n, key, end) => Kind::Scroll(n, key, end.map(&convert)),
                    Kind::Text(value, options) => Kind::Text(value, options),
                    Kind::Button(label, msg, options) => Kind::Button(label, convert(msg), options),
                    Kind::Input {
                        value,
                        placeholder,
                        field,
                        changed,
                        submit,
                    } => {
                        let convert = convert.clone();
                        let submit = match submit {
                            Submit::Blur => Submit::Blur,
                            Submit::Next => Submit::Next,
                            Submit::Message(msg) => Submit::Message(convert(msg)),
                        };
                        Kind::Input {
                            value,
                            placeholder,
                            field,
                            changed: Box::new(move |value| convert(changed(value))),
                            submit,
                        }
                    }
                };
                Node { kind, style }
            })
            .collect();
        View(nodes, self.1.map(convert))
    }

    /// Androidの「戻る」でメッセージを送る。画面全体を返す最上位の要素に指定する。
    /// 指定のない画面ではOSの標準動作に戻る。iOSでも使えるよう画面上の操作も用意する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// #[derive(Clone)]
    /// enum Msg { Edit }
    /// let preview = col([text("プレビュー"), button("編集", Msg::Edit)]).on_back(Msg::Edit);
    /// ```
    pub fn on_back(mut self, message: M) -> Self {
        self.1 = Some(message);
        self
    }

    pub(crate) fn back_message(&self) -> Option<&M> {
        self.1.as_ref()
    }

    /// [`input`]、[`identifier_input`]、[`text_area`]でキーボードの決定キーを押したときに送るメッセージ。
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
            *submit = Submit::Message(message);
        }
        self
    }

    /// キーボードの「次へ」で、画面の定義順に次の入力欄へ移る。
    /// 次の欄がなければ編集を終える。[決定時の送信](Self::on_submit)と併用すると後の指定が優先される。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// enum Msg { Name(String), Number(String), Save }
    /// let form = col([
    ///     input("", "店名", Msg::Name).focus_next(),
    ///     identifier_input("", "会員番号", "例 0001", Msg::Number).on_submit(Msg::Save),
    /// ]);
    /// ```
    pub fn focus_next(mut self) -> Self {
        if let Kind::Input { submit, .. } = &mut self.0[0].kind {
            *submit = Submit::Next;
        }
        self
    }

    /// ボタンや入力欄に表示とは別の読み上げ名を付ける。
    /// 空白だけの場合はボタンの表示や入力欄の案内文を使う。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let remove = button("削除", 1).accessibility_label("買い物を削除");
    /// let start = input("", "YYYY-MM-DD", |s| s).accessibility_label("開始日");
    /// ```
    pub fn accessibility_label(mut self, label: impl ToString) -> Self {
        let label = label.to_string();
        let empty = label.trim().is_empty();
        match &mut self.0[0].kind {
            Kind::Button(_, _, options) => {
                options.label = if empty { String::new() } else { label };
            }
            Kind::Input {
                field, placeholder, ..
            } => match field {
                Field::Identifier(name) | Field::Multiline(name) => {
                    *name = if empty { placeholder.clone() } else { label };
                }
                _ if empty => *field = Field::Text,
                _ => *field = Field::Named(label),
            },
            _ => {}
        }
        self
    }

    /// [ボタン](button)をチェックボックスとして読み上げる。表示と値はアプリが更新する。
    pub fn checked(mut self, checked: bool) -> Self {
        if let Kind::Button(_, _, options) = &mut self.0[0].kind {
            options.checked = Some(checked);
        }
        self
    }

    /// 絞り込みなどの[ボタン](button)が選択中かどうかを読み上げに伝える。
    pub fn selected(mut self, selected: bool) -> Self {
        if let Kind::Button(_, _, options) = &mut self.0[0].kind {
            options.selected = Some(selected);
        }
        self
    }

    /// [ボタン](button)を薄く表示し、タップや読み上げからの操作を受け付けない。
    pub fn disabled(mut self, disabled: bool) -> Self {
        if let Kind::Button(_, _, options) = &mut self.0[0].kind {
            options.disabled = disabled;
        }
        self
    }

    /// [文章](text)を長押ししてコピーできるようにする。iOSでは文章全体をコピーする。
    pub fn selectable(mut self) -> Self {
        if let Kind::Text(_, options) = &mut self.0[0].kind {
            options.selectable = true;
        }
        self
    }

    /// [文章](text)の表示行数を制限し、収まらない末尾を省略する。0で制限を解除する。
    /// 元の文章は保持するため、非表示にしたい情報は渡さないこと。
    pub fn max_lines(mut self, lines: u16) -> Self {
        if let Kind::Text(_, options) = &mut self.0[0].kind {
            options.max_lines = lines;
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

    /// 同じ親の中で[行](row)や[列](col)を識別し、追加や並べ替えの後も入力欄を引き継ぐ。
    /// 同じ親の下で重複せず、表示順が変わっても同じ値になるIDを指定する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// let shops = [(42, "本店"), (81, "支店")];
    /// let page = col(shops.map(|(id, name)| {
    ///     row([input(name, "店名", move |s| (id, s))]).key(id)
    /// }));
    /// ```
    pub fn key(mut self, id: u32) -> Self {
        if let Kind::Column(_, key) | Kind::Row(_, key) = &mut self.0[0].kind {
            *key = Some(id);
        }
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
            Kind::Button(_, msg, options) if !options.disabled => Some(msg),
            _ => None,
        }
    }

    pub(crate) fn submit_message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Input {
                submit: Submit::Message(msg),
                ..
            } => Some(msg),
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
            if Self::patches(&self.0, &old.0, out) {
                return;
            }
            // 全体を送り直す場合は、途中まで書いた差分を捨てる。
            out.clear();
        }

        out.push(1.0);
        for (index, node) in self.0.iter().enumerate() {
            node.encode(index, out);
        }
    }

    pub(crate) fn append_rows(&self, old: &Self, id: u32, out: &mut Vec<f64>) -> bool {
        let start = id as usize;
        if start == 0 || start > old.0.len() || self.0.len() < old.0.len() {
            return false;
        }
        let index = start - 1;
        let (scroll, before) = (&self.0[index], &old.0[index]);
        let (Kind::Scroll(count, key, more), Kind::Scroll(previous, old_key, Some(_))) =
            (&scroll.kind, &before.kind)
        else {
            return false;
        };
        if key != old_key || scroll.style != before.style || count < previous || *previous == 0 {
            return false;
        }

        // 一覧の後ろに別の要素があると番号がずれる。従来どおり全体を送り直す。
        let mut rows = 0;
        let mut children = 0;
        let mut last = start;
        for (offset, node) in old.0[start..].iter().enumerate() {
            if children == 0 {
                rows += 1;
                last = start + offset;
                children = 1;
            }
            children -= 1;
            if let Kind::Column(n, _) | Kind::Row(n, _) | Kind::Scroll(n, ..) = node.kind {
                children += n;
            }
        }
        if rows != *previous {
            return false;
        }
        out.clear();
        let same = |range: std::ops::Range<usize>, out: &mut Vec<f64>| {
            Self::patches(&self.0[range.clone()], &old.0[range], out) && out.is_empty()
        };
        if !same(0..index, out) || !same(start..last, out) {
            return false;
        }
        // 末尾の「さらに表示」ボタンは新しい行に置き換えられる。
        let remove = !same(last..old.0.len(), out);
        if remove && !matches!(old.0[last].kind, Kind::Button(..)) {
            return false;
        }
        let from = if remove { last } else { old.0.len() };
        let added = count - previous + usize::from(remove);
        if added == 0
            || self.0[from..]
                .iter()
                .any(|node| matches!(node.kind, Kind::Input { .. } | Kind::Scroll(..)))
        {
            return false;
        }
        out.clear();
        out.extend([
            crate::runtime::APPEND_ROWS,
            f64::from(id),
            f64::from(remove),
            added as f64,
            f64::from(more.is_some()),
        ]);
        for (index, node) in self.0.iter().enumerate().skip(from) {
            node.encode(index, out);
        }
        true
    }

    fn patches(now: &[Node<M>], old: &[Node<M>], out: &mut Vec<f64>) -> bool {
        if now.len() != old.len() {
            return false;
        }
        let mut restyled_text = false;
        for (index, (new, old)) in now.iter().zip(old).enumerate() {
            let same_style = new.style == old.style;
            let (operation, value) = match (&new.kind, &old.kind) {
                (Kind::Button(a, _, options), Kind::Button(b, _, previous)) => {
                    if same_style && a == b && options == previous {
                        continue;
                    }
                    // 操作対象や役割が変わったら古いタップを引き継がない。
                    if (options.is_plain() && previous.is_plain())
                        || options.name(a) != previous.name(b)
                        || options.checked.is_some() != previous.checked.is_some()
                    {
                        return false;
                    }
                    out.push(5.0);
                    new.encode(index, out);
                    continue;
                }
                (Kind::Text(_, a), Kind::Text(_, b)) if !same_style || a != b => {
                    restyled_text = true;
                    out.push(5.0);
                    new.encode(index, out);
                    continue;
                }
                _ if !same_style => return false,
                (Kind::Column(a, k), Kind::Column(b, l)) | (Kind::Row(a, k), Kind::Row(b, l))
                    if a == b && k == l =>
                {
                    continue;
                }
                (Kind::Scroll(a, k, end), Kind::Scroll(b, l, old_end))
                    if a == b && k == l && end.is_some() == old_end.is_some() =>
                {
                    continue;
                }
                (Kind::Text(a, _), Kind::Text(b, _)) if a == b => continue,
                (Kind::Text(value, _), Kind::Text(..)) => (2.0, value),
                (
                    Kind::Input {
                        value,
                        placeholder,
                        field,
                        submit,
                        ..
                    },
                    Kind::Input {
                        value: old,
                        placeholder: hint,
                        field: old_field,
                        submit: old_submit,
                        ..
                    },
                ) if placeholder == hint
                    && field == old_field
                    && submit.code() == old_submit.code() =>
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
        // 旧版のJavaScriptは文字装飾の差分を読めない。従来のボタンだけの画面は旧形式で送る。
        !restyled_text
            || now.iter().any(
                |node| matches!(&node.kind, Kind::Button(_, _, options) if !options.is_plain()),
            )
    }
}

fn encode_string(value: &str, out: &mut Vec<f64>) {
    out.push(value.chars().count() as f64);
    out.extend(value.chars().map(|c| c as u32 as f64));
}
