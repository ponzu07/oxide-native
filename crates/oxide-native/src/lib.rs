//! Rustで画面と状態の変化を定義する。

mod runtime;
#[cfg(test)]
mod tests;
mod view;

#[doc(hidden)]
pub use runtime::{Runtime, runtime};

pub mod prelude {
    pub use crate::view::{View, button, col, input, row, scroll, text};
}

/// JSとC++から呼ぶ関数を書き出す。
///
/// 呼び出しは同じスレッドで行い、次の呼び出しまでに結果をコピーする。
/// 状態の復元時は、入力領域に保存した内容を書き込んで同じバイト数で復元する。
///
/// 第4引数で端末に保存する部分への参照を返し、第5引数で保存内容から初期状態を作る。
/// 開発中のコード差し替えでは、この指定に関係なく状態全体を引き継ぐ。
#[macro_export]
macro_rules! app {
    ($state:ty, $update:path, $view:path $(,)?) => {
        $crate::app!(@export $crate::runtime::<$state, _, ()>($update, $view, None));
    };
    ($state:ty, $update:path, $view:path, $persist:path, $restore:path $(,)?) => {
        $crate::app!(@export $crate::runtime::<$state, _, _>(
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
