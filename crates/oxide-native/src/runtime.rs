use crate::view::View;
use serde::{Serialize, de::DeserializeOwned};

const TAP_SLOP: f64 = 10.0;
const DOWN: u32 = 0;
const MOVE: u32 = 1;
const UP: u32 = 2;
const CHANGE: u32 = 4;
const SUBMIT: u32 = 5;
const END_REACHED: u32 = 6;
const REMOUNT: u32 = 7;
const BACK: u32 = 8;
const APPEARANCE: u32 = 9;
const WINDOW: u32 = 10;
const COMMAND: u32 = 12;
const KEYBOARD: u32 = 13;
const FOCUS: u32 = 14;
const HANDLED: f64 = 8.0;
const KEEP_PRESS: f64 = 11.0;
const SKIP_STORE: f64 = 4.0;
pub(crate) const APPEND_ROWS: f64 = 6.0;

enum Cause {
    Change,
    Notification,
    More(u32),
    Other,
}

/// 端末の配色。取得できない場合はライト表示を使う。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ColorScheme {
    #[default]
    Light,
    Dark,
}

/// アプリのウィンドウと端末の表示設定。物理ピクセル数やキーボードを除いた領域とは異なる。
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub struct Window {
    /// React Nativeのレイアウト単位での幅。取得前は0。
    pub width: f32,
    /// React Nativeのレイアウト単位での高さ。取得前は0。
    pub height: f32,
    /// OSが通知したソフトキーボードの高さ。非表示や未取得のときは0。
    /// フローティング表示や分割画面では、隠れる領域と一致しないことがある。
    pub keyboard_height: f32,
    /// 端末の文字倍率。標準は1。文字の実寸はOSと文字サイズによって異なる。
    pub font_scale: f32,
    /// 端末の配色。
    pub color_scheme: ColorScheme,
}

impl Default for Window {
    fn default() -> Self {
        Self {
            width: 0.0,
            height: 0.0,
            keyboard_height: 0.0,
            font_scale: 1.0,
            color_scheme: ColorScheme::Light,
        }
    }
}

/// 操作を受け取った後の処理。更新関数の戻り値が`()`なら常に[`Update::Render`]になる。
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Update {
    /// 画面と保存内容を比較し、変更を反映する。
    Render,
    /// 絞り込みなど、保存内容が変わらない操作で画面だけを更新する。
    /// JavaScript側で`saveOnEdit`を有効にした場合、文字の変更では保存内容も比較する。
    ViewOnly,
    /// 入力をそのまま下書きに反映し、画面の組み立てと保存用の変換を省く。
    ///
    /// 入力中に操作の対象が変わらず、入力欄以外の更新を次の描画まで待てる場合に使う。
    /// 端末に下書きも保存するには、保存対象に含め、JavaScript側で`saveOnEdit`を有効にする。
    /// 文字を整形する場合やエラー表示を消す場合は[`Update::ViewOnly`]か[`Update::Render`]を返す。
    /// 文字の変更以外では常に画面と保存内容を比較する。
    Draft,
}

impl From<()> for Update {
    fn from(_: ()) -> Self {
        Self::Render
    }
}

/// 更新と同時にJavaScriptへ依頼を送る場合の戻り値。
///
/// [`Update::send`]で文字列を渡す。依頼のない操作では`Update::Render.into()`などを返す。
pub struct Response {
    update: Update,
    command: Option<String>,
}

impl<T: Into<Update>> From<T> for Response {
    fn from(value: T) -> Self {
        Self {
            update: value.into(),
            command: None,
        }
    }
}

impl Update {
    /// 描画と保存の処理後に、JavaScriptの`onCommand`で文字列を受け取る。
    /// 返事は画面全体の[`View::on_message`]に届く。依頼は保存も再送もされない。
    ///
    /// ```
    /// use oxide_native::prelude::*;
    ///
    /// fn update(count: &mut u32, confirm: bool) -> Response {
    ///     if confirm {
    ///         return Update::ViewOnly.send("confirm");
    ///     }
    ///     *count = 0;
    ///     Update::Render.into()
    /// }
    /// ```
    pub fn send(self, command: impl Into<String>) -> Response {
        Response {
            update: self,
            command: Some(command.into()),
        }
    }
}

struct Press<M> {
    action: Option<M>,
    keyboard_closed: bool,
    id: u32,
    x: f64,
    y: f64,
}

impl<M> Press<M> {
    fn contains(&self, id: u32, x: f64, y: f64) -> bool {
        let dx = x - self.x;
        let dy = y - self.y;
        self.id == id && dx * dx + dy * dy <= TAP_SLOP * TAP_SLOP
    }
}

// マクロにメッセージの型を指定せずに済むよう、型を推論してから隠す。
pub trait Runtime {
    fn start(&mut self) -> u32;
    fn event(&mut self, id: u32, phase: u32, x: f64, y: f64) -> u32;
    fn change(&mut self, id: u32, len: u32) -> u32;
    fn output(&self) -> &[f64];
    fn save(&mut self) -> u32;
    fn store(&mut self) -> u32;
    fn state(&self) -> &[u8];
    fn input(&mut self, len: u32) -> &mut [u8];
    fn restore(&mut self, len: u32) -> u32;
    fn load(&mut self, len: u32) -> u32;
}

type Storage<S, D> = (fn(&S) -> &D, fn(D) -> S);

enum Screen<S, M> {
    Fixed(fn(&S) -> View<M>),
    Themed(fn(&S, ColorScheme) -> View<M>),
    Responsive(fn(&S, Window) -> View<M>),
}

impl<S, M> Screen<S, M> {
    fn build(&self, state: &S, window: Window) -> View<M> {
        match self {
            Self::Fixed(view) => view(state),
            Self::Themed(view) => view(state, window.color_scheme),
            Self::Responsive(view) => view(state, window),
        }
    }
}

struct App<S, M, D, R> {
    update: fn(&mut S, M) -> R,
    view: Screen<S, M>,
    window: Window,
    storage: Option<Storage<S, D>>,
    state: S,
    screen: Option<View<M>>,
    draft: bool,
    commands: bool,
    press: Option<Press<M>>,
    output: Vec<f64>,
    snapshot: Vec<u8>,
}

pub fn runtime<S, M, D, R>(
    update: fn(&mut S, M) -> R,
    view: fn(&S) -> View<M>,
    storage: Option<Storage<S, D>>,
) -> Box<dyn Runtime>
where
    S: Default + Serialize + DeserializeOwned + 'static,
    M: Clone + 'static,
    D: Serialize + DeserializeOwned + 'static,
    R: Into<Response> + 'static,
{
    create(update, Screen::Fixed(view), storage)
}

pub fn themed_runtime<S, M, D, R>(
    update: fn(&mut S, M) -> R,
    view: fn(&S, ColorScheme) -> View<M>,
    storage: Option<Storage<S, D>>,
) -> Box<dyn Runtime>
where
    S: Default + Serialize + DeserializeOwned + 'static,
    M: Clone + 'static,
    D: Serialize + DeserializeOwned + 'static,
    R: Into<Response> + 'static,
{
    create(update, Screen::Themed(view), storage)
}

pub fn responsive_runtime<S, M, D, R>(
    update: fn(&mut S, M) -> R,
    view: fn(&S, Window) -> View<M>,
    storage: Option<Storage<S, D>>,
) -> Box<dyn Runtime>
where
    S: Default + Serialize + DeserializeOwned + 'static,
    M: Clone + 'static,
    D: Serialize + DeserializeOwned + 'static,
    R: Into<Response> + 'static,
{
    create(update, Screen::Responsive(view), storage)
}

fn create<S, M, D, R>(
    update: fn(&mut S, M) -> R,
    view: Screen<S, M>,
    storage: Option<Storage<S, D>>,
) -> Box<App<S, M, D, R>>
where
    S: Default,
{
    Box::new(App {
        update,
        view,
        window: Window::default(),
        storage,
        state: S::default(),
        screen: None,
        draft: false,
        commands: false,
        press: None,
        output: Vec::new(),
        snapshot: Vec::new(),
    })
}

impl<S, M, D, R> App<S, M, D, R> {
    fn render(&mut self, cause: Cause) -> u32 {
        let next = self.view.build(&self.state, self.window);
        let previous = self.screen.as_ref();
        let notification = matches!(cause, Cause::Notification);
        let appended = match (cause, previous) {
            (Cause::More(id), Some(old)) => next.append_rows(old, id, &mut self.output),
            _ => false,
        };
        if !appended {
            next.encode(previous, &mut self.output);
        }
        // 通知で別の表示が変わっても、押しているボタンが同じならタップを最後まで受け取る。
        if notification
            && let Some(press) = &self.press
            && !self.output.is_empty()
        {
            if self.output[0] != 1.0 && previous.is_some_and(|old| next.same_button(old, press.id))
            {
                self.output.insert(0, KEEP_PRESS);
            } else {
                self.press = None;
            }
        }
        self.screen = Some(next);
        self.draft = false;
        self.output.len() as u32
    }

    fn mount(&mut self, state: S) -> u32 {
        self.state = state;
        self.press = None;
        self.screen = None;
        self.render(Cause::Other)
    }

    // 操作には最新の下書きを渡す。描画の比較元には、まだ表示していない確認文などを含めない。
    fn draft_actions(&self) -> Option<View<M>> {
        self.draft
            .then(|| self.view.build(&self.state, self.window))
    }

    fn remember_press(&mut self, draft: Option<&View<M>>)
    where
        M: Clone,
    {
        // 同じ表示のまま対象が入れ替わっても、最初の通知より前の操作を送る。
        if let Some(press) = &mut self.press
            && press.action.is_none()
        {
            press.action = draft
                .or(self.screen.as_ref())
                .and_then(|view| view.message(press.id))
                .cloned();
        }
    }

    fn notify(&mut self, msg: M, draft: Option<View<M>>) -> u32
    where
        M: Clone,
        R: Into<Response>,
    {
        self.remember_press(draft.as_ref());
        if self.apply(msg, Cause::Notification) == 0 {
            self.output.push(HANDLED);
        }
        self.output.len() as u32
    }

    // 画面が変わらない確定と、取り消した操作や古い通知に対する空の差分を区別する。
    fn ignored(&mut self, phase: u32) -> u32 {
        if self.storage.is_some() && matches!(phase, UP | CHANGE | SUBMIT | END_REACHED) {
            self.output.push(SKIP_STORE);
        }
        self.output.len() as u32
    }

    fn apply(&mut self, msg: M, cause: Cause) -> u32
    where
        R: Into<Response>,
    {
        let Response { update, command } = (self.update)(&mut self.state, msg).into();
        if matches!(cause, Cause::Change) && update == Update::Draft {
            // 押している間に最後の文字が届いても、下書きだけなら操作先は変わらない。
            self.draft = true;
            self.output.push(SKIP_STORE);
        } else {
            if !matches!(cause, Cause::Notification) {
                self.press = None;
            }
            self.render(cause);
            if update == Update::ViewOnly {
                self.output.insert(0, SKIP_STORE);
            }
        }
        if self.commands
            && let Some(text) = command
        {
            // 描画と同じ文字列表現で先頭に付ける。古いJavaScriptには描画分だけを返す。
            let offset = self.output.len();
            self.output.push(f64::from(COMMAND));
            crate::view::encode_string(&text, &mut self.output);
            self.output.rotate_left(offset);
        }
        self.output.len() as u32
    }
}

impl<S, M, D, R> Runtime for App<S, M, D, R>
where
    S: Default + Serialize + DeserializeOwned,
    M: Clone,
    D: Serialize + DeserializeOwned,
    R: Into<Response>,
{
    fn start(&mut self) -> u32 {
        self.mount(S::default())
    }

    fn event(&mut self, id: u32, phase: u32, x: f64, y: f64) -> u32 {
        self.output.clear();
        if id == 0 && phase == COMMAND {
            self.commands = x == 1.0;
            return 0;
        }
        if phase == WINDOW || (id == 0 && matches!(phase, APPEARANCE | KEYBOARD)) {
            let mut next = self.window;
            if phase == KEYBOARD {
                if !matches!(self.view, Screen::Responsive(_)) {
                    return 0;
                }
                next.keyboard_height = x as f32;
                if !next.keyboard_height.is_finite() || x < 0.0 {
                    return 0;
                }
            } else if phase == WINDOW {
                if !matches!(self.view, Screen::Responsive(_)) || id == 0 {
                    return 0;
                }
                next.width = x as f32;
                next.height = y as f32;
                if ![next.width, next.height]
                    .iter()
                    .all(|v| v.is_finite() && *v > 0.0)
                {
                    return 0;
                }
                // 対象の部品がないので、先頭の整数に文字倍率の1000倍を入れる。
                next.font_scale = id as f32 / 1000.0;
            } else {
                if matches!(self.view, Screen::Fixed(_)) {
                    return 0;
                }
                next.color_scheme = if x == 1.0 {
                    ColorScheme::Dark
                } else {
                    ColorScheme::Light
                };
                // 起動と再読み込みのときだけ、必要な通知を中継に伝える。
                if y == 1.0 {
                    self.window = next;
                    self.output.push(f64::from(APPEARANCE));
                    if matches!(self.view, Screen::Responsive(_)) {
                        self.output.push(f64::from(WINDOW));
                        self.output.push(f64::from(KEYBOARD));
                    }
                    return self.output.len() as u32;
                }
            }
            if self.window == next {
                return 0;
            }
            // 閉じる通知の後に表示領域が広がる場合も、押している間だけ操作を保つ。
            let expanding_after_hide = next.height > self.window.height
                && self.press.as_ref().is_some_and(|p| p.keyboard_closed);
            let height_only = phase == KEYBOARD
                || (phase == WINDOW
                    && (self.window.keyboard_height > 0. || expanding_after_hide)
                    && next.width == self.window.width
                    && next.font_scale == self.window.font_scale
                    && (next.width > next.height) == (self.window.width > self.window.height));
            if height_only && let Some(press) = &mut self.press {
                if phase == KEYBOARD {
                    press.keyboard_closed = next.keyboard_height == 0.;
                }
                self.remember_press(self.draft_actions().as_ref());
            }
            self.window = next;
            // 起動時は保存内容の復元後に初めて描画する。
            if self.screen.is_none() {
                return 0;
            }
            let changes = self.render(Cause::Other);
            if !height_only || changes > 0 {
                self.press = None;
            }
            return changes;
        }
        if phase == FOCUS {
            if id == 0 || !matches!(x, 0.0 | 1.0) {
                return 0;
            }
            let draft = self.draft_actions();
            let Some(msg) = draft
                .as_ref()
                .or(self.screen.as_ref())
                .and_then(|view| view.focus_message(id, x == 1.0))
            else {
                return 0;
            };
            return self.notify(msg, draft);
        }
        let press = self.press.take();
        if id == 0 && phase == REMOUNT {
            // 保存用の変換ができなくても、現在の状態から新しい画面を作り直せる。
            self.screen = None;
            return self.render(Cause::Other);
        }
        let draft = if matches!(phase, UP | SUBMIT | END_REACHED | BACK) {
            self.draft_actions()
        } else {
            None
        };
        let Some(screen) = draft.as_ref().or(self.screen.as_ref()) else {
            return self.ignored(phase);
        };
        if id == 0 && phase == BACK {
            let Some(msg) = screen.back_message() else {
                return 0;
            };
            if self.apply(msg.clone(), Cause::Other) == 0 {
                // 表示の差分がない場合も、アプリが戻る操作を処理したことを伝える。
                self.output.push(HANDLED);
            }
            return self.output.len() as u32;
        }
        if matches!(phase, SUBMIT | END_REACHED) {
            let msg = if phase == SUBMIT {
                screen.submit_message(id)
            } else {
                screen.end_message(id)
            };
            let Some(msg) = msg else {
                return self.ignored(phase);
            };
            // 旧版のJavaScriptは末尾の通知で0を渡すため、従来どおり全体を送る。
            let cause = if phase == END_REACHED && x == APPEND_ROWS {
                Cause::More(id)
            } else {
                Cause::Other
            };
            return self.apply(msg.clone(), cause);
        }
        let Some(msg) = screen.message(id) else {
            return self.ignored(phase);
        };
        if phase == DOWN {
            self.press = Some(Press {
                id,
                x,
                y,
                action: None,
                keyboard_closed: false,
            });
        } else if let Some(start) = press.filter(|p| p.contains(id, x, y)) {
            match phase {
                MOVE => self.press = Some(start),
                UP => return self.apply(start.action.unwrap_or_else(|| msg.clone()), Cause::Other),
                _ => {}
            }
        }
        self.ignored(phase)
    }

    fn change(&mut self, id: u32, len: u32) -> u32 {
        self.output.clear();
        if len as usize != self.snapshot.len() {
            return 0;
        }
        let Ok(value) = std::str::from_utf8(&self.snapshot) else {
            return 0;
        };
        // 入力欄の番号は1から始まる。0は画面全体に届く通知に使う。
        if id == 0 {
            let draft = self.draft_actions();
            let Some(screen) = draft.as_ref().or(self.screen.as_ref()) else {
                return 0;
            };
            let Some(msg) = screen.receive(value) else {
                return 0;
            };
            return self.notify(msg, draft);
        }
        let Some(msg) = self
            .screen
            .as_mut()
            .and_then(|screen| screen.change(id, value))
        else {
            return self.ignored(CHANGE);
        };
        self.apply(msg, Cause::Change)
    }

    fn output(&self) -> &[f64] {
        &self.output
    }

    fn save(&mut self) -> u32 {
        self.snapshot = serde_json::to_vec(&self.state).unwrap_or_default();
        self.snapshot.len() as u32
    }

    fn store(&mut self) -> u32 {
        let Some((persist, _)) = self.storage else {
            self.snapshot.clear();
            return 0;
        };
        self.snapshot = serde_json::to_vec(persist(&self.state)).unwrap_or_default();
        self.snapshot.len() as u32
    }

    fn state(&self) -> &[u8] {
        &self.snapshot
    }

    fn input(&mut self, len: u32) -> &mut [u8] {
        self.snapshot.clear();
        self.snapshot.resize(len as usize, 0);
        &mut self.snapshot
    }

    fn restore(&mut self, len: u32) -> u32 {
        // 再読み込みに失敗したら、中継側が端末の保存内容から起動し直す。
        self.output.clear();
        if len as usize != self.snapshot.len() {
            return 0;
        }
        match serde_json::from_slice(&self.snapshot) {
            Ok(state) => self.mount(state),
            Err(_) => 0,
        }
    }

    fn load(&mut self, len: u32) -> u32 {
        self.output.clear();
        let Some((_, restore)) = self.storage else {
            return 0;
        };
        if len as usize != self.snapshot.len() {
            return 0;
        }
        match serde_json::from_slice(&self.snapshot) {
            Ok(data) => self.mount(restore(data)),
            Err(_) => 0,
        }
    }
}
