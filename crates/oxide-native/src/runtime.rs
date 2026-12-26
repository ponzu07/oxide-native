use crate::view::View;
use serde::{Serialize, de::DeserializeOwned};

const TAP_SLOP: f64 = 10.0;
const DOWN: u32 = 0;
const MOVE: u32 = 1;
const UP: u32 = 2;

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

struct App<S, M, D> {
    update: fn(&mut S, M),
    view: fn(&S) -> View<M>,
    storage: Option<Storage<S, D>>,
    state: S,
    screen: Option<View<M>>,
    press: Option<Press>,
    output: Vec<f64>,
    snapshot: Vec<u8>,
}

pub fn runtime<S, M, D>(
    update: fn(&mut S, M),
    view: fn(&S) -> View<M>,
    storage: Option<Storage<S, D>>,
) -> Box<dyn Runtime>
where
    S: Default + Serialize + DeserializeOwned + 'static,
    M: Clone + 'static,
    D: Serialize + DeserializeOwned + 'static,
{
    Box::new(App {
        update,
        view,
        storage,
        state: S::default(),
        screen: None,
        press: None,
        output: Vec::new(),
        snapshot: Vec::new(),
    })
}

impl<S, M, D> App<S, M, D> {
    fn render(&mut self) -> u32 {
        let next = (self.view)(&self.state);
        next.encode(self.screen.as_ref(), &mut self.output);
        self.screen = Some(next);
        self.output.len() as u32
    }

    fn mount(&mut self, state: S) -> u32 {
        self.state = state;
        self.press = None;
        self.screen = None;
        self.render()
    }
}

impl<S, M, D> Runtime for App<S, M, D>
where
    S: Default + Serialize + DeserializeOwned,
    M: Clone,
    D: Serialize + DeserializeOwned,
{
    fn start(&mut self) -> u32 {
        self.mount(S::default())
    }

    fn event(&mut self, id: u32, phase: u32, x: f64, y: f64) -> u32 {
        self.output.clear();
        let press = self.press.take();
        let Some(msg) = self.screen.as_ref().and_then(|screen| screen.message(id)) else {
            return 0;
        };
        if phase == DOWN {
            self.press = Some(Press { id, x, y });
        } else if let Some(start) = press.filter(|p| p.contains(id, x, y)) {
            match phase {
                MOVE => self.press = Some(start),
                UP => {
                    (self.update)(&mut self.state, msg.clone());
                    return self.render();
                }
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
        self.press = None;
        (self.update)(&mut self.state, msg);
        self.render()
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
