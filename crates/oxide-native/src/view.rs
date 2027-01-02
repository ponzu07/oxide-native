pub mod testing;

/// 画面の要素を深さ優先で並べ、1から始まる通し番号で操作と更新の対象を指定する。
pub struct View<M>(Vec<Node<M>>, Option<M>, Option<Receiver<M>>);

type FocusChange<M> = Box<dyn Fn(bool) -> M + Send + Sync>;
type Receiver<M> = Box<dyn Fn(&str) -> Option<M> + Send + Sync>;

struct Node<M> {
    kind: Kind<M>,
    style: Style,
}

enum Kind<M> {
    Column(usize, Option<u32>),
    Row(usize, Option<u32>),
    Scroll(usize, u32, Option<M>),
    Text(String, TextOptions),
    Image(Image),
    Button(String, M, ButtonOptions),
    Input {
        value: String,
        placeholder: String,
        field: Field,
        changed: Box<dyn Fn(String) -> M + Send + Sync>,
        focus: Option<FocusChange<M>>,
        auto_focus: bool,
        submit: Submit<M>,
        inline: bool,
        max_length: u16,
        keyboard: KeyboardType,
        disabled: bool,
    },
}

/// 1行の入力欄を開いたときに端末へ求めるキーボード。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u8)]
pub enum KeyboardType {
    /// 欄の種類に合わせる。
    #[default]
    Default = 0,
    /// 0から9の数字。
    NumberPad = 1,
    /// 小数点付きの数字。
    DecimalPad = 2,
    /// 電話番号。
    PhonePad = 3,
    /// メールアドレス。
    EmailAddress = 4,
    /// ウェブアドレス。Androidでは自動訂正を切った文字キーを使う。
    Url = 5,
}

#[derive(PartialEq)]
enum Field {
    Text,
    Named(String),
    Identifier(String),
    Multiline(String),
    Search(String),
}

impl Field {
    fn label(&self) -> Option<&str> {
        match self {
            Self::Text => None,
            Self::Named(label)
            | Self::Identifier(label)
            | Self::Multiline(label)
            | Self::Search(label) => Some(label),
        }
    }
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

/// 1行に収まらない文章のどこを省略するかを指定する。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Ellipsis {
    /// 先頭を省略し、末尾を残す。
    Start,
    /// 中央を省略し、先頭と末尾を残す。
    Middle,
    /// 末尾を省略し、先頭を残す。
    #[default]
    End,
}

#[derive(Default, PartialEq)]
struct Lines {
    count: u16,
    ellipsis: Ellipsis,
}

impl Lines {
    fn argument(&self) -> f64 {
        match self.ellipsis {
            Ellipsis::End => f64::from(self.count),
            Ellipsis::Start => 1.,
            Ellipsis::Middle => 2.,
        }
    }
}

#[derive(Default, PartialEq)]
struct TextOptions {
    label: String,
    selectable: bool,
    heading: bool,
    lines: Lines,
}

#[derive(PartialEq)]
struct Image {
    name: String,
    width: u16,
    height: u16,
    label: String,
}

#[derive(Default, PartialEq)]
struct ButtonOptions {
    label: String,
    checked: Option<bool>,
    selected: Option<bool>,
    disabled: bool,
    lines: Lines,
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
    test_id: Option<Box<str>>,
    horizontal: f64,
    vertical: f64,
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

/// JavaScript側で登録した画像を縦横比を保って枠に収める。幅と高さはレイアウトと同じ単位。
/// 未登録の名前には空の枠を表示する。内容を伝える画像には[読み上げ名](View::accessibility_label)を付ける。
///
/// ```
/// use oxide_native::prelude::*;
///
/// let logo: View<()> = image("shop", 80, 60).accessibility_label("駅前書店");
/// ```
pub fn image<M>(name: impl ToString, width: u16, height: u16) -> View<M> {
    View::new(Kind::Image(Image {
        name: name.to_string(),
        width,
        height,
        label: String::new(),
    }))
}

/// タップが成立したらメッセージを送る。
/// 内側の余白は上下左右に8ずつ。余白をなくすには[`padding(0.)`](View::padding)を指定する。
pub fn button<M>(label: impl ToString, message: M) -> View<M> {
    View::new(Kind::Button(
        label.to_string(),
        message,
        ButtonOptions::default(),
    ))
    .padding(8.0)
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
    input_field(value, placeholder.to_string(), Field::Text, changed)
}

/// 検索用の1行入力欄。入力のたびに検索語を受け取る。
/// キーボードに検索キーを指定し、Androidでは検索結果を隠さないよう[全画面入力を抑える](View::disable_fullscreen_input)。
/// キーを押したときにも処理するには[決定時の送信](View::on_submit)を指定する。
///
/// ```
/// use oxide_native::prelude::*;
/// enum Msg { Query(String), Search }
/// let field = search_input("", "店名や番号で検索", Msg::Query).on_submit(Msg::Search);
/// ```
pub fn search_input<M>(
    value: impl ToString,
    placeholder: impl ToString,
    changed: impl Fn(String) -> M + Send + Sync + 'static,
) -> View<M> {
    let placeholder = placeholder.to_string();
    let field = Field::Search(placeholder.clone());
    input_field(value, placeholder, field, changed).disable_fullscreen_input()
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
    let field = Field::Multiline(placeholder.clone());
    input_field(value, placeholder, field, changed)
}

/// 会員番号や商品コードを先頭の0も含めて文字列で受け取る。
/// 数字以外も入力できる。iOSでは数字と記号のキーボードで始まり、改行キーで編集を終える。
///
/// `label`は読み上げと入力欄の識別に使う。欄ごとに異なる固定の名前を指定し、
/// 空欄に表示する入力例は`placeholder`に渡す。`label`が空白だけの場合は入力例を読み上げ名に使う。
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
    let placeholder = placeholder.to_string();
    let mut label = label.to_string();
    if label.trim().is_empty() {
        label = placeholder.clone();
    }
    input_field(value, placeholder, Field::Identifier(label), changed)
}

fn input_field<M>(
    value: impl ToString,
    placeholder: String,
    field: Field,
    changed: impl Fn(String) -> M + Send + Sync + 'static,
) -> View<M> {
    View::new(Kind::Input {
        value: value.to_string(),
        placeholder,
        field,
        changed: Box::new(changed),
        focus: None,
        auto_focus: false,
        submit: Submit::Blur,
        inline: false,
        max_length: 0,
        keyboard: KeyboardType::Default,
        disabled: false,
    })
}

impl<M> Node<M> {
    fn new(kind: Kind<M>) -> Self {
        Self {
            kind,
            style: Style {
                test_id: None,
                horizontal: 0.0,
                vertical: 0.0,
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
            Kind::Text(_, options) if !options.label.is_empty() => 69.0,
            Kind::Text(_, options) if options.lines.ellipsis != Ellipsis::End => 67.0,
            Kind::Text(_, options) if *options != TextOptions::default() => 61.0,
            Kind::Text(..) => 3.0,
            Kind::Image(_) => 64.0,
            Kind::Button(_, _, options) if options.lines.ellipsis != Ellipsis::End => 68.0,
            Kind::Button(_, _, options) if options.lines.count != 0 => 66.0,
            Kind::Button(_, _, options) if !options.is_plain() => 8.0,
            Kind::Button(..) => 4.0,
            Kind::Scroll(_, _, Some(_)) => 26.0,
            Kind::Scroll(_, _, None) => 6.0,
            Kind::Input {
                field,
                focus,
                auto_focus,
                submit,
                inline,
                max_length,
                keyboard,
                disabled,
                ..
            } => {
                let code = match field {
                    Field::Text => 5,
                    Field::Identifier(_) => 7,
                    Field::Named(_) => 9,
                    Field::Multiline(_) => 60,
                    Field::Search(_) => 65,
                };
                // 無効な欄は種類と装飾だけを送り、決定キーの操作は登録しない。
                let tag = f64::from(code + if *disabled { 120 } else { submit.code() });
                let tag = tag + f64::from(*keyboard as u8) * 7680.;
                let tag = if *inline { tag + 240.0 } else { tag };
                let tag = if !disabled && focus.is_some() {
                    tag + 960.0
                } else {
                    tag
                };
                let tag = if *max_length > 0 { tag + 3840.0 } else { tag };
                if !disabled && *auto_focus {
                    tag + 1920.0
                } else {
                    tag
                }
            }
        };
        let style = &self.style;
        // IDを付けた要素だけ、種類の前に0とIDを送る。
        if let Some(id) = &style.test_id {
            out.push(0.);
            encode_string(id, out);
        }
        let extended = style.extra != ExtraStyle::default();
        // 上下と左右の余白が同じなら、従来の形式で送る。
        let split = style.horizontal != style.vertical;
        let tag = if extended { kind + 10.0 } else { kind };
        out.extend([
            if split { tag + 480.0 } else { tag },
            (index + 1) as f64,
            style.horizontal,
            style.gap,
            style.size,
        ]);
        if split {
            out.push(style.vertical);
        }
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
            Kind::Image(image) => {
                out.extend([f64::from(image.width), f64::from(image.height)]);
                encode_string(&image.name, out);
                encode_string(&image.label, out);
            }
            Kind::Text(value, options) => {
                encode_string(value, out);
                if !options.label.is_empty() {
                    encode_string(&options.label, out);
                    out.push(f64::from(options.lines.ellipsis != Ellipsis::End));
                }
                if *options != TextOptions::default() {
                    let flags = u8::from(options.selectable) | (u8::from(options.heading) << 1);
                    out.extend([f64::from(flags), options.lines.argument()]);
                }
            }
            Kind::Button(value, _, options) => {
                encode_string(value, out);
                if !options.is_plain() {
                    options.encode(out);
                    if options.lines.count != 0 {
                        out.push(options.lines.argument());
                    }
                }
            }
            Kind::Input {
                value,
                placeholder,
                field,
                max_length,
                ..
            } => {
                encode_string(value, out);
                encode_string(placeholder, out);
                if let Some(label) = field.label() {
                    encode_string(label, out);
                }
                if *max_length > 0 {
                    out.push(f64::from(*max_length));
                }
            }
        }
    }
}

impl<M> View<M> {
    fn new(kind: Kind<M>) -> Self {
        Self(vec![Node::new(kind)], None, None)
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
        Self(nodes, None, None)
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
                    Kind::Image(image) => Kind::Image(image),
                    Kind::Button(label, msg, options) => Kind::Button(label, convert(msg), options),
                    Kind::Input {
                        value,
                        placeholder,
                        field,
                        changed,
                        focus,
                        auto_focus,
                        inline,
                        max_length,
                        keyboard,
                        submit,
                        disabled,
                    } => {
                        let convert = convert.clone();
                        let focus = focus.map(|callback| {
                            let convert = convert.clone();
                            Box::new(move |active| convert(callback(active))) as FocusChange<N>
                        });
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
                            focus,
                            auto_focus,
                            inline,
                            max_length,
                            keyboard,
                            submit,
                            disabled,
                        }
                    }
                };
                Node { kind, style }
            })
            .collect();
        let back = self.1.map(&convert);
        let receive = self.2.map(|receive| {
            Box::new(move |value: &str| receive(value).map(&convert)) as Receiver<N>
        });
        View(nodes, back, receive)
    }

    /// JavaScriptの`subscribe`から受け取った文字列をメッセージに変換する。
    /// 画面全体を返す最上位の要素に指定する。`None`を返した通知は無視する。
    /// 押下中に通知を処理すると、ボタンは最初の通知直前のメッセージを保つ。
    /// 最新の入力は更新時に状態から読む。対象の変更時に操作を取り消すには行に[`Self::key`]を指定する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// enum Msg { Refresh }
    /// let home = text("予定").on_message(|value| (value == "active").then_some(Msg::Refresh));
    /// ```
    pub fn on_message(
        mut self,
        receive: impl Fn(&str) -> Option<M> + Send + Sync + 'static,
    ) -> Self {
        self.2 = Some(Box::new(receive));
        self
    }

    pub(crate) fn receive(&self, value: &str) -> Option<M> {
        self.2.as_ref()?(value)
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

    /// 表示時かfalseからtrueに変わったときに入力欄を選ぶ。既定はfalse。
    /// 再描画やfalseへの変更では入力先を変えない。無効な欄を除き、同時に指定した最初の欄を選ぶ。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// enum Msg { Edit(String) }
    /// let name = input("", "店名", Msg::Edit).auto_focus(true);
    /// ```
    pub fn auto_focus(mut self, active: bool) -> Self {
        if let Kind::Input { auto_focus, .. } = &mut self.0[0].kind {
            *auto_focus = active;
        }
        self
    }

    /// 入力欄にフォーカスが移るとtrue、外れるとfalseを渡す。
    /// 入力値は編集時のメッセージで受け取る。欄の削除や無効化では終了の通知を保証しない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// enum Msg { Edit(String), Focus(bool) }
    /// let name = input("", "店名", Msg::Edit).on_focus_change(Msg::Focus);
    /// ```
    pub fn on_focus_change(mut self, changed: impl Fn(bool) -> M + Send + Sync + 'static) -> Self {
        if let Kind::Input { focus, .. } = &mut self.0[0].kind {
            *focus = Some(Box::new(changed));
        }
        self
    }

    /// 入力欄でキーボードの決定キーを押したときに送るメッセージ。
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

    /// 1行入力のキーボードを指定する。入力できる文字や貼り付けの内容は端末によって異なる。
    /// 保存前にアプリで値を確認する。複数行の入力欄では指定を無視する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// let contact = input("", "メールアドレス", |s| s).keyboard_type(KeyboardType::EmailAddress);
    /// ```
    pub fn keyboard_type(mut self, kind: KeyboardType) -> Self {
        if let Kind::Input {
            field, keyboard, ..
        } = &mut self.0[0].kind
            && !matches!(field, Field::Multiline(_))
        {
            *keyboard = kind;
        }
        self
    }

    /// キーボードからの入力と貼り付けに上限を設ける。0で解除する。
    /// UTF-16の単位で数える。たとえば「本📚」は3単位。
    /// 既存の値は切り捨てない。保存できる内容はアプリでも確認する。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// let field = identifier_input("", "会員番号", "例 001234", |s| s).max_length(6);
    /// ```
    pub fn max_length(mut self, length: u16) -> Self {
        if let Kind::Input { max_length, .. } = &mut self.0[0].kind {
            *max_length = length;
        }
        self
    }

    /// Androidのキーボードに、画面全体を入力に使わないよう求める。
    /// 横向きでも入力欄の隣に操作ボタンを残したいときに使う。
    /// キーボードによっては指定が反映されない。iOSの動作は変わらない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    /// let field = input("", "タスク", |s| s).disable_fullscreen_input();
    /// ```
    pub fn disable_fullscreen_input(mut self) -> Self {
        if let Kind::Input { inline, .. } = &mut self.0[0].kind {
            *inline = true;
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

    /// 表示や読み上げ名を変えずに、UIテストで使うIDを指定する。
    /// 前後の空白を除き、空文字なら解除する。入力内容や個人情報は含めない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let save = button("保存", ()).test_id("save-card");
    /// ```
    pub fn test_id(mut self, id: impl AsRef<str>) -> Self {
        let id = id.as_ref().trim();
        self.0[0].style.test_id = (!id.is_empty()).then(|| id.into());
        self
    }

    /// 文章やボタン、入力欄、画像に表示とは別の読み上げ名を付ける。
    /// 空白だけの場合は文章やボタンの表示、入力欄の案内文を使い、画像は読み上げない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let points = text::<()>("30 pt").accessibility_label("30ポイント");
    /// let remove = button("削除", 1).accessibility_label("買い物を削除");
    /// let start = input("", "YYYY-MM-DD", |s| s).accessibility_label("開始日");
    /// ```
    pub fn accessibility_label(mut self, label: impl ToString) -> Self {
        let label = label.to_string();
        let empty = label.trim().is_empty();
        match &mut self.0[0].kind {
            Kind::Button(_, _, ButtonOptions { label: name, .. })
            | Kind::Text(_, TextOptions { label: name, .. })
            | Kind::Image(Image { label: name, .. }) => {
                *name = if empty { String::new() } else { label };
            }
            Kind::Input {
                field, placeholder, ..
            } => match field {
                Field::Identifier(name) | Field::Multiline(name) | Field::Search(name) => {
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

    /// ボタンや入力欄の操作を無効にする。無効な入力欄は値を表示し、[次へ](Self::focus_next)では飛ばす。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let number = identifier_input("0012", "番号", "例 0001", |s| s).disabled(true);
    /// ```
    pub fn disabled(mut self, disabled: bool) -> Self {
        match &mut self.0[0].kind {
            Kind::Button(_, _, options) => options.disabled = disabled,
            Kind::Input { disabled: flag, .. } => *flag = disabled,
            _ => {}
        }
        self
    }

    /// [文章](text)を読み上げ機能で探せる見出しにする。文字の大きさや太さは変えない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let title = text::<()>("本棚").heading().bold().size(24.);
    /// ```
    pub fn heading(mut self) -> Self {
        if let Kind::Text(_, options) = &mut self.0[0].kind {
            options.heading = true;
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

    /// [文章](text)や[ボタン](button)の表示行数を制限し、末尾を省略する。0で制限を解除する。
    /// ボタンの読み上げ名は省略しない。
    /// 元の文章は保持するため、非表示にしたい情報は渡さないこと。
    pub fn max_lines(self, lines: u16) -> Self {
        self.line_limit(lines, Ellipsis::End)
    }

    /// [文章](text)や[ボタン](button)を1行で表示し、収まらない部分を省略する。
    /// [表示行数](Self::max_lines)も指定した場合は、後から指定した方を使う。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// let store = button("あおば書店 中央駅前店", 1).single_line(Ellipsis::Middle);
    /// let path: View<()> = text("写真/会員証/表面.png").single_line(Ellipsis::Start);
    /// ```
    pub fn single_line(self, ellipsis: Ellipsis) -> Self {
        self.line_limit(1, ellipsis)
    }

    fn line_limit(mut self, count: u16, ellipsis: Ellipsis) -> Self {
        let lines = Lines { count, ellipsis };
        match &mut self.0[0].kind {
            Kind::Text(_, options) => options.lines = lines,
            Kind::Button(_, _, options) => options.lines = lines,
            _ => {}
        }
        self
    }

    /// 上下左右の内側の余白を一括で指定する。先に指定した余白も置き換える。
    pub fn padding(self, padding: f64) -> Self {
        self.padding_horizontal(padding).padding_vertical(padding)
    }

    /// 左右の内側の余白だけを指定する。
    pub fn padding_horizontal(mut self, padding: f64) -> Self {
        self.0[0].style.horizontal = padding;
        self
    }

    /// 上下の内側の余白だけを指定する。
    pub fn padding_vertical(mut self, padding: f64) -> Self {
        self.0[0].style.vertical = padding;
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
    /// 最上位の列に指定すると、列自体も画面の幅まで伸ばす。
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

    pub(crate) fn same_button(&self, previous: &Self, id: u32) -> bool {
        fn button<M>(view: &View<M>, id: u32) -> Option<(&str, &ButtonOptions, &Style)> {
            let node = view.0.get(id.checked_sub(1)? as usize)?;
            match &node.kind {
                Kind::Button(label, _, options) if !options.disabled => {
                    Some((label, options, &node.style))
                }
                _ => None,
            }
        }
        button(self, id).is_some_and(|current| Some(current) == button(previous, id))
    }

    pub(crate) fn focus_message(&self, id: u32, active: bool) -> Option<M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Input {
                focus: Some(change),
                disabled: false,
                ..
            } => Some(change(active)),
            _ => None,
        }
    }

    pub(crate) fn submit_message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Input {
                submit: Submit::Message(msg),
                disabled: false,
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
        let Kind::Input {
            value,
            changed,
            disabled: false,
            ..
        } = &mut node.kind
        else {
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
                (Kind::Image(a), Kind::Image(b)) if a == b => continue,
                (Kind::Text(value, _), Kind::Text(..)) => (2.0, value),
                (
                    Kind::Input {
                        value,
                        placeholder,
                        field,
                        focus,
                        auto_focus,
                        inline,
                        max_length,
                        keyboard,
                        submit,
                        disabled,
                        ..
                    },
                    Kind::Input {
                        value: old,
                        placeholder: hint,
                        field: old_field,
                        focus: old_focus,
                        auto_focus: old_auto_focus,
                        inline: old_inline,
                        max_length: old_max_length,
                        keyboard: old_keyboard,
                        submit: old_submit,
                        disabled: old_disabled,
                        ..
                    },
                ) if placeholder == hint
                    && field == old_field
                    && inline == old_inline
                    && max_length == old_max_length
                    && keyboard == old_keyboard
                    && disabled == old_disabled
                    && (*disabled
                        || (submit.code() == old_submit.code()
                            && auto_focus == old_auto_focus
                            && focus.is_some() == old_focus.is_some())) =>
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

pub(crate) fn encode_string(value: &str, out: &mut Vec<f64>) {
    out.push(value.chars().count() as f64);
    out.extend(value.chars().map(|c| c as u32 as f64));
}
