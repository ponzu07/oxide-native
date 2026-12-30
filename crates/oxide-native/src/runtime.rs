use crate::view::View;
use serde::{Serialize, de::DeserializeOwned};

const TAP_SLOP: f64 = 10.0;
const DOWN: u32 = 0;
const MOVE: u32 = 1;
const UP: u32 = 2;
const SUBMIT: u32 = 5;
const END_REACHED: u32 = 6;
const REMOUNT: u32 = 7;
const BACK: u32 = 8;
const BACK_HANDLED: f64 = 8.0;
const SKIP_STORE: f64 = 4.0;
pub(crate) const APPEND_ROWS: f64 = 6.0;

enum Cause {
    Change,
    More(u32),
    Other,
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
    /// 入力欄以外の表示や入力時の処理が変わらない場合に使う。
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

struct Press {
    id: u32,
    x: f64,
    y: f64,
}

impl Press {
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

struct App<S, M, D, R> {
    update: fn(&mut S, M) -> R,
    view: fn(&S) -> View<M>,
    storage: Option<Storage<S, D>>,
    state: S,
    screen: Option<View<M>>,
    draft: bool,
    press: Option<Press>,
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
    R: Into<Update> + 'static,
{
    Box::new(App {
        update,
        view,
        storage,
        state: S::default(),
        screen: None,
        draft: false,
        press: None,
        output: Vec::new(),
        snapshot: Vec::new(),
    })
}

impl<S, M, D, R> App<S, M, D, R> {
    fn render(&mut self, cause: Cause) -> u32 {
        let next = (self.view)(&self.state);
        let previous = self.screen.as_ref();
        let appended = match (cause, previous) {
            (Cause::More(id), Some(old)) => next.append_rows(old, id, &mut self.output),
            _ => false,
        };
        if !appended {
            next.encode(previous, &mut self.output);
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

    fn apply(&mut self, msg: M, cause: Cause) -> u32
    where
        R: Into<Update>,
    {
        let update = (self.update)(&mut self.state, msg).into();
        if matches!(cause, Cause::Change) && update == Update::Draft {
            // 押している間に最後の文字が届いても、下書きだけなら操作先は変わらない。
            self.draft = true;
            self.output.push(SKIP_STORE);
            return 1;
        }
        self.press = None;
        let length = self.render(cause);
        if update == Update::ViewOnly {
            self.output.insert(0, SKIP_STORE);
            length + 1
        } else {
            length
        }
    }
}

impl<S, M, D, R> Runtime for App<S, M, D, R>
where
    S: Default + Serialize + DeserializeOwned,
    M: Clone,
    D: Serialize + DeserializeOwned,
    R: Into<Update>,
{
    fn start(&mut self) -> u32 {
        self.mount(S::default())
    }

    fn event(&mut self, id: u32, phase: u32, x: f64, y: f64) -> u32 {
        self.output.clear();
        let press = self.press.take();
        if id == 0 && phase == REMOUNT {
            // 保存用の変換ができなくても、現在の状態から新しい画面を作り直せる。
            self.screen = None;
            return self.render(Cause::Other);
        }
        // 次の操作のメッセージには、下書きの値が含まれることがある。
        if self.draft && matches!(phase, UP | SUBMIT | END_REACHED | BACK) {
            self.screen = Some((self.view)(&self.state));
            self.draft = false;
        }
        let Some(screen) = self.screen.as_ref() else {
            return 0;
        };
        if id == 0 && phase == BACK {
            let Some(msg) = screen.back_message() else {
                return 0;
            };
            if self.apply(msg.clone(), Cause::Other) == 0 {
                // 表示の差分がない場合も、アプリが戻る操作を処理したことを伝える。
                self.output.push(BACK_HANDLED);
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
                return 0;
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
            return 0;
        };
        if phase == DOWN {
            self.press = Some(Press { id, x, y });
        } else if let Some(start) = press.filter(|p| p.contains(id, x, y)) {
            match phase {
                MOVE => self.press = Some(start),
                UP => return self.apply(msg.clone(), Cause::Other),
                _ => {}
            }
        }
        0
    }

    fn change(&mut self, id: u32, len: u32) -> u32 {
        self.output.clear();
        if len as usize != self.snapshot.len() {
            return 0;
        }
        let Ok(value) = std::str::from_utf8(&self.snapshot) else {
            return 0;
        };
        let Some(msg) = self
            .screen
            .as_mut()
            .and_then(|screen| screen.change(id, value))
        else {
            return 0;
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
