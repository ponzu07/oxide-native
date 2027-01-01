//! Rustで画面と状態の変化を定義する。
//!
//! [`prelude`]から画面の部品を読み込み、[`app!`]で状態、更新処理、画面を登録する。
//! Expoの設定とビルド手順は[導入ガイド](https://github.com/ponzu07/oxide-native#install-in-an-expo-app)を参照。
//!
//! ```
//! use oxide_native::prelude::*;
//!
//! fn update(count: &mut i32, delta: i32) {
//!     *count += delta;
//! }
//!
//! fn view(count: &i32) -> View<i32> {
//!     col([
//!         text(count).size(48.0),
//!         row([button("-", -1), button("+", 1)]).gap(12.0),
//!     ])
//! }
//!
//! oxide_native::app!(i32, update, view);
//! ```

mod runtime;
#[cfg(test)]
mod tests;
mod view;
pub use view::testing;

#[doc(hidden)]
pub use runtime::{Runtime, responsive_runtime, runtime, themed_runtime};

/// 画面の組み立てに使う関数と型。
pub mod prelude {
    pub use crate::runtime::{ColorScheme, Response, Update, Window};
    pub use crate::view::{
        Ellipsis, KeyboardType, View, button, col, identifier_input, image, input, row, scroll,
        search_input, text, text_area,
    };
}

/// JSとC++から呼ぶ関数を書き出す。
///
/// 呼び出しは同じスレッドで行い、次の呼び出しまでに結果をコピーする。
/// 状態の復元時は、入力領域に保存した内容を書き込んで同じバイト数で復元する。
///
/// 第4引数で端末に保存する部分への参照を返し、第5引数で保存内容から初期状態を作る。
/// 開発中のコード差し替えでは、この指定に関係なく状態全体を引き継ぐ。
///
/// `themed = view`を指定すると、画面の第2引数に端末の配色が届く。
/// 配色が変わると、現在の状態から画面を作り直す。
///
/// ```
/// use oxide_native::prelude::*;
///
/// fn update(_: &mut (), _: ()) {}
///
/// fn view(_: &(), scheme: ColorScheme) -> View<()> {
///     let (ink, paper) = match scheme {
///         ColorScheme::Light => (0xff172d34, 0xfff2f6f6),
///         ColorScheme::Dark => (0xffe6f5f2, 0xff102120),
///     };
///     col([text("本棚").color(ink)]).grow().background(paper)
/// }
///
/// oxide_native::app!((), update, themed = view);
/// ```
///
/// `responsive = view`では、配色に加えてウィンドウの大きさと文字倍率を受け取る。
/// 向きや表示設定が変わっても状態は保持される。
///
/// ```
/// use oxide_native::prelude::*;
///
/// fn update(_: &mut (), _: ()) {}
///
/// fn view(_: &(), window: Window) -> View<()> {
///     let actions = [button("編集", ()), button("削除", ())];
///     if window.width < 360.0 || window.font_scale >= 1.5 {
///         col(actions).stretch().gap(8.0)
///     } else {
///         row(actions).gap(16.0)
///     }
/// }
///
/// oxide_native::app!((), update, responsive = view);
/// ```
///
/// 状態は`Default`、`serde::Serialize`、`serde::de::DeserializeOwned`を実装する。
/// メッセージには`Clone`が必要。端末への読み書きは[JavaScript側](https://github.com/ponzu07/oxide-native/blob/main/examples/todo/index.js)で設定する。
///
/// ```
/// use oxide_native::prelude::*;
///
/// // 入力中の文字は再起動後に復元せず、確定した名前だけを残す。
/// type State = (String, String);
/// #[derive(Clone)]
/// enum Msg { Type(String), Save }
///
/// fn update(state: &mut State, msg: Msg) -> Update {
///     match msg {
///         Msg::Type(value) => {
///             state.0 = value;
///             Update::Draft
///         }
///         Msg::Save => {
///             state.1 = std::mem::take(&mut state.0);
///             Update::Render
///         }
///     }
/// }
///
/// fn view(state: &State) -> View<Msg> {
///     col([input(&state.0, "名前", Msg::Type), button("保存", Msg::Save), text(&state.1)])
/// }
///
/// fn persist(state: &State) -> &String { &state.1 }
/// fn restore(name: String) -> State { (String::new(), name) }
/// oxide_native::app!(State, update, view, persist, restore);
/// ```
#[macro_export]
macro_rules! app {
    ($state:ty, $update:path, responsive = $view:path $(,)?) => {
        $crate::app!(@export $crate::responsive_runtime::<$state, _, (), _>($update, $view, None));
    };
    ($state:ty, $update:path, responsive = $view:path, $persist:path, $restore:path $(,)?) => {
        $crate::app!(@export $crate::responsive_runtime::<$state, _, _, _>(
            $update, $view, Some(($persist, $restore))
        ));
    };
    ($state:ty, $update:path, themed = $view:path $(,)?) => {
        $crate::app!(@export $crate::themed_runtime::<$state, _, (), _>($update, $view, None));
    };
    ($state:ty, $update:path, themed = $view:path, $persist:path, $restore:path $(,)?) => {
        $crate::app!(@export $crate::themed_runtime::<$state, _, _, _>(
            $update, $view, Some(($persist, $restore))
        ));
    };
    ($state:ty, $update:path, $view:path $(,)?) => {
        $crate::app!(@export $crate::runtime::<$state, _, (), _>($update, $view, None));
    };
    ($state:ty, $update:path, $view:path, $persist:path, $restore:path $(,)?) => {
        $crate::app!(@export $crate::runtime::<$state, _, _, _>(
            $update, $view, Some(($persist, $restore))
        ));
    };
    (@export $app:expr) => {
        std::thread_local! {
            static OXIDE_APP: std::cell::RefCell<Box<dyn $crate::Runtime>> =
                std::cell::RefCell::new($app);
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_start() -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.start())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_event(id: u32, phase: u32, x: f64, y: f64) -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.event(id, phase, x, y))
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_change(id: u32, len: u32) -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.change(id, len))
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_output() -> *const f64 {
            OXIDE_APP.with_borrow(|app| app.output().as_ptr())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_save() -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.save())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_store() -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.store())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_state() -> *const u8 {
            OXIDE_APP.with_borrow(|app| app.state().as_ptr())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_input(len: u32) -> *mut u8 {
            OXIDE_APP.with_borrow_mut(|app| app.input(len).as_mut_ptr())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_restore(len: u32) -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.restore(len))
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_load(len: u32) -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.load(len))
        }
    };
}
