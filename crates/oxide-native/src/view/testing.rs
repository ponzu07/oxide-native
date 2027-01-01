//! テスト用IDで画面の表示と操作を確認する。
//!
//! 画面の部品からメッセージを取り出し、更新関数に渡してテストできる。
//! 更新後は新しい状態で画面を組み立て直す。キーボードや描画は端末で確認する。
//!
//! ```
//! use oxide_native::{prelude::*, testing::find};
//!
//! fn view(count: &i32) -> View<i32> {
//!     col([
//!         text(count).test_id("count"),
//!         button("+", 1).test_id("add"),
//!     ])
//! }
//!
//! let mut count = 0;
//! let delta = find(&view(&count), "add").unwrap().tap().unwrap();
//! count += delta;
//! assert_eq!(find(&view(&count), "count").unwrap().text(), Some("1"));
//! ```

use super::{Kind, View};
use std::fmt;

/// 指定したIDから要素を1つに特定できなかった理由。
#[derive(Debug, Eq, PartialEq)]
#[non_exhaustive]
pub enum LookupError {
    /// 見つからないID。
    Missing(String),
    /// 複数の要素が使っているID。
    Duplicate(String),
}

impl fmt::Display for LookupError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing(id) => write!(f, "画面にテスト用ID{id:?}がありません"),
            Self::Duplicate(id) => write!(f, "画面にテスト用ID{id:?}が複数あります"),
        }
    }
}

impl std::error::Error for LookupError {}

/// [テスト用ID](View::test_id)に一致した要素。
pub struct Element<'a, M> {
    view: &'a View<M>,
    index: usize,
}

/// 表示内容や読み上げ名に関係なく、テスト用IDが一致する要素を1つ取得する。
pub fn find<'a, M>(view: &'a View<M>, id: &str) -> Result<Element<'a, M>, LookupError> {
    let mut matches = view
        .0
        .iter()
        .enumerate()
        .filter(|(_, node)| node.style.test_id.as_deref() == Some(id));
    let (index, _) = matches
        .next()
        .ok_or_else(|| LookupError::Missing(id.into()))?;
    if matches.next().is_some() {
        return Err(LookupError::Duplicate(id.into()));
    }
    Ok(Element { view, index })
}

impl<'a, M> Element<'a, M> {
    fn id(&self) -> u32 {
        self.index as u32 + 1
    }

    /// 省略前の文章、ボタンの本文、入力欄の現在の値を返す。空欄は空文字になる。
    pub fn text(&self) -> Option<&'a str> {
        match &self.view.0[self.index].kind {
            Kind::Text(text, _) | Kind::Button(text, _, _) | Kind::Input { value: text, .. } => {
                Some(text)
            }
            _ => None,
        }
    }

    /// 押せるボタンならタップ時のメッセージを返す。
    pub fn tap(&self) -> Option<M>
    where
        M: Clone,
    {
        self.view.message(self.id()).cloned()
    }

    /// 編集できる入力欄に、端末から届く変更後の文字列全体を渡す。入力上限は端末側で適用する。
    pub fn change(&self, value: impl Into<String>) -> Option<M> {
        match &self.view.0[self.index].kind {
            Kind::Input {
                changed,
                disabled: false,
                ..
            } => Some(changed(value.into())),
            _ => None,
        }
    }

    /// 入力先になったときや外れたときに送るメッセージを返す。
    pub fn focus(&self, active: bool) -> Option<M> {
        self.view.focus_message(self.id(), active)
    }

    /// 決定キーで送るメッセージを返す。次の欄への移動ではメッセージを送らない。
    pub fn submit(&self) -> Option<M>
    where
        M: Clone,
    {
        self.view.submit_message(self.id()).cloned()
    }

    /// 一覧の末尾に達したときのメッセージを返す。
    pub fn end_reached(&self) -> Option<M>
    where
        M: Clone,
    {
        self.view.end_message(self.id()).cloned()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::prelude::*;

    #[test]
    fn ids_are_unique_and_independent_of_labels() {
        let screen = col([
            button("保存", 1).test_id(" save "),
            row([button("保存", 2).test_id("dupe")]),
            text("save").accessibility_label("保存").test_id("dupe"),
            text("空").test_id("old").test_id("   "),
        ]);
        assert_eq!(find(&screen, "save").unwrap().tap(), Some(1));
        for id in ["", "保存", "old", " save "] {
            assert!(matches!(find(&screen, id), Err(LookupError::Missing(name)) if name == id));
        }
        assert!(
            matches!(find(&screen, "dupe"), Err(LookupError::Duplicate(name)) if name == "dupe")
        );
    }

    #[test]
    fn inspect_the_value_separately_from_the_placeholder_or_label() {
        let screen = row([
            text("東京📚駅前図書館")
                .single_line(Ellipsis::Middle)
                .test_id("name"),
            button("読む", 1)
                .accessibility_label("本を読む")
                .test_id("read"),
            input("", "名前", |_| 2).test_id("input"),
            image("logo", 8, 8)
                .accessibility_label("本")
                .test_id("logo"),
        ])
        .test_id("books");
        for (id, expected) in [
            ("name", Some("東京📚駅前図書館")),
            ("read", Some("読む")),
            ("input", Some("")),
            ("logo", None),
            ("books", None),
        ] {
            assert_eq!(find(&screen, id).unwrap().text(), expected);
        }
        assert!(find(&screen, "logo").unwrap().tap().is_none());
        assert!(find(&screen, "name").unwrap().change("x").is_none());
    }

    #[test]
    fn dispatch_from_a_nested_row_after_mapping() {
        let child = col([
            identifier_input("0000", "会員番号", "例", |s| s)
                .on_focus_change(|active| active.to_string())
                .on_submit("送信".into())
                .test_id("number"),
            button("解除", "解除".into()).test_id("unlock"),
            search_input("", "検索", |s| s)
                .focus_next()
                .test_id("search"),
        ])
        .map(|msg| (4, msg));
        let view = scroll([child])
            .on_end_reached((7, "続き".into()))
            .test_id("list");
        let number = find(&view, "number").unwrap();
        assert_eq!(number.change("000123"), Some((4, "000123".into())));
        assert_eq!(number.focus(true), Some((4, "true".into())));
        assert_eq!(number.focus(false), Some((4, "false".into())));
        assert_eq!(number.submit(), Some((4, "送信".into())));
        assert_eq!(number.text(), Some("0000"));
        assert_eq!(
            find(&view, "unlock").unwrap().tap(),
            Some((4, "解除".into()))
        );
        assert_eq!(
            find(&view, "list").unwrap().end_reached(),
            Some((7, "続き".into()))
        );
        assert!(find(&view, "search").unwrap().submit().is_none());
    }

    #[test]
    fn disabled_controls_cannot_send_messages() {
        let screen = col([
            button("確定", 1).disabled(true).test_id("send"),
            text_area("メモ", "本文", |_| panic!("無効な欄への入力"))
                .on_focus_change(|_| panic!("無効な欄への移動"))
                .on_submit(2)
                .disabled(true)
                .test_id("note"),
        ]);
        let field = find(&screen, "note").unwrap();
        assert_eq!(field.text(), Some("メモ"));
        assert!(field.change("追記").is_none());
        assert!(field.focus(true).is_none());
        assert!(field.submit().is_none());
        assert!(find(&screen, "send").unwrap().tap().is_none());
    }
}
