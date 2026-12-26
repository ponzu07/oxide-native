//! Rustで画面と状態の変化を定義する。

mod runtime;
#[cfg(test)]
mod tests;
mod view;

#[doc(hidden)]
pub use runtime::{Runtime, runtime};

pub mod prelude {
    pub use crate::view::{View, button, col, row, text};
}

/// JSとC++から呼ぶ関数を書き出す。
///
/// 呼び出しは同じスレッドで行い、次の呼び出しまでに結果をコピーする。
/// 状態の復元時は、入力領域に保存した内容を書き込んで同じバイト数で復元する。
#[macro_export]
macro_rules! app {
    ($state:ty, $update:path, $view:path $(,)?) => {
        std::thread_local! {
            static OXIDE_APP: std::cell::RefCell<Box<dyn $crate::Runtime>> =
                std::cell::RefCell::new($crate::runtime::<$state, _>($update, $view));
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
        pub extern "C" fn oxide_output() -> *const f64 {
            OXIDE_APP.with_borrow(|app| app.output().as_ptr())
        }

        #[unsafe(no_mangle)]
        pub extern "C" fn oxide_save() -> u32 {
            OXIDE_APP.with_borrow_mut(|app| app.save())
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
    };
}
