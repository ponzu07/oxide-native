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

use super::{Kind, Submit, View};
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

/// 要素に設定した読み上げ名と状態。端末での読み上げ方はOSと設定によって異なる。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[non_exhaustive]
pub struct Accessibility<'a> {
    /// 読み上げ名。省略時は文章やボタンの本文、入力欄の案内文を使う。
    pub label: Option<&'a str>,
    /// チェックボックスの状態。指定がなければ`None`。
    pub checked: Option<bool>,
    /// ボタンの選択状態。指定がなければ`None`。
    pub selected: Option<bool>,
    /// 操作を無効にしたボタンや入力欄。
    pub disabled: bool,
    /// 見出しに指定した文章。
    pub heading: bool,
}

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

    /// 要素の[テスト用ID](View::test_id)を返す。指定がなければ`None`。
    pub fn test_id(&self) -> Option<&'a str> {
        self.view.0[self.index].style.test_id.as_deref()
    }

    /// [次へ](View::focus_next)で移動する先の入力欄を返す。
    /// 画面の定義順に、編集できる最初の欄を選ぶ。IDがない欄も対象になる。
    /// 次へ進む設定がないときや、移動先がないときは`None`。
    ///
    /// ```
    /// use oxide_native::{prelude::*, testing::find};
    ///
    /// let form = col([
    ///     input("", "店名", |s| s).focus_next().test_id("name"),
    ///     input("", "番号", |s| s).test_id("number"),
    /// ]);
    /// let name = find(&form, "name").unwrap();
    /// assert_eq!(name.next_input().unwrap().test_id(), Some("number"));
    /// ```
    pub fn next_input(&self) -> Option<Self> {
        if !matches!(
            self.view.0[self.index].kind,
            Kind::Input {
                disabled: false,
                submit: Submit::Next,
                ..
            }
        ) {
            return None;
        }
        let (index, _) =
            self.view
                .0
                .iter()
                .enumerate()
                .skip(self.index + 1)
                .find(|(_, node)| {
                    matches!(
                        node.kind,
                        Kind::Input {
                            disabled: false,
                            ..
                        }
                    )
                })?;
        Some(Self {
            view: self.view,
            index,
        })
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

    /// 画面の定義から読み上げ名と状態を取得する。入力値は含めない。
    ///
    /// ```
    /// use oxide_native::{prelude::*, testing::find};
    ///
    /// let task = button("✓", ()).test_id("task").checked(false)
    ///     .accessibility_label("本を返す");
    /// let info = find(&task, "task").unwrap().accessibility();
    /// assert_eq!(info.label, Some("本を返す"));
    /// assert_eq!(info.checked, Some(false));
    /// ```
    pub fn accessibility(&self) -> Accessibility<'a> {
        let mut info = Accessibility::default();
        let label = match &self.view.0[self.index].kind {
            Kind::Text(text, options) => {
                info.heading = options.heading;
                if options.label.is_empty() {
                    text
                } else {
                    &options.label
                }
            }
            Kind::Button(text, _, options) => {
                info.checked = options.checked;
                info.selected = options.selected;
                info.disabled = options.disabled;
                if options.label.is_empty() {
                    text
                } else {
                    &options.label
                }
            }
            Kind::Input {
                placeholder,
                field,
                disabled,
                ..
            } => {
                info.disabled = *disabled;
                field.label().unwrap_or(placeholder)
            }
            Kind::Image(image) => &image.label,
            _ => return info,
        };
        info.label = (!label.is_empty()).then_some(label);
        info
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
    fn next_input_follows_nested_rows_and_skips_read_only_fields() {
        let screen = col([
            input("", "名前", |v| v).test_id("name").focus_next(),
            row([
                input("控え", "番号", |v| v).test_id("copy").disabled(true),
                button("複製", String::new()).test_id("button"),
            ]),
            scroll([
                identifier_input("", "番号", "例 001", |v| v)
                    .test_id(" number ")
                    .focus_next(),
                text_area("", "メモ", |v| v)
                    .on_focus_change(|active| active.to_string())
                    .test_id("note")
                    .focus_next(),
            ]),
        ])
        .map(Some);
        let name = find(&screen, "name").unwrap();
        let number = name.next_input().unwrap();
        assert_eq!(number.test_id(), Some("number"));
        assert_eq!(
            number.change("000314159"),
            Some(Some("000314159".to_owned()))
        );
        let note = number.next_input().unwrap();
        assert_eq!(note.test_id(), Some("note"));
        assert_eq!(note.focus(true), Some(Some("true".to_owned())));
        assert!(note.next_input().is_none());
        assert!(find(&screen, "button").unwrap().next_input().is_none());
    }

    #[test]
    fn next_input_includes_an_unnamed_field_and_needs_no_clone() {
        struct Edit(String);
        let screen = col([
            search_input("", "検索", Edit)
                .test_id("search")
                .focus_next(),
            text_area("", "内容", Edit).focus_next(),
            input("", "内容", Edit).test_id("end"),
        ]);
        let body = find(&screen, "search").unwrap().next_input().unwrap();
        assert_eq!(body.test_id(), None);
        assert_eq!(body.change("本").unwrap().0, "本");
        assert_eq!(body.next_input().unwrap().test_id(), Some("end"));
    }

    #[test]
    fn next_input_respects_submit_order_and_disabled_sources() {
        let screen = col([
            input("", "無効", |s| s)
                .focus_next()
                .disabled(true)
                .test_id("off"),
            input("", "入力", |s| s).test_id("default"),
            input("", "入力", |s| s)
                .test_id("save")
                .focus_next()
                .on_submit("保存".to_owned()),
            input("", "入力", |s| s)
                .test_id("next")
                .on_submit("保存".to_owned())
                .focus_next(),
            input("", "入力", |s| s).test_id("last").focus_next(),
            input("", "末尾", |s| s).disabled(true),
        ]);
        for id in ["off", "default", "save", "last"] {
            assert!(find(&screen, id).unwrap().next_input().is_none(), "{id}");
        }
        assert_eq!(
            find(&screen, "save").unwrap().submit().as_deref(),
            Some("保存")
        );
        let next = find(&screen, "next").unwrap();
        assert_eq!(next.next_input().unwrap().test_id(), Some("last"));
        assert!(next.submit().is_none());
    }

    #[test]
    fn accessible_names_do_not_include_the_input_value() {
        let view = col([
            input("入力値", "店名", |v| v).test_id("name"),
            identifier_input("00123", "　 ", "会員番号", |v| v)
                .test_id("number")
                .disabled(true),
            identifier_input("00123", "", "コード", |v| v).test_id("code"),
            identifier_input("00123", "番号", "例 001", |v| v).test_id("label"),
            input("値", "", |v| v).test_id("unnamed"),
            text_area("下書き", "メモ", |v| v)
                .accessibility_label("感想")
                .test_id("note"),
            search_input("本", "検索", |v| v).test_id("search"),
        ]);
        let info = |id| find(&view, id).unwrap().accessibility();
        assert_eq!(info("name").label, Some("店名"));
        assert_eq!(info("number").label, Some("会員番号"));
        assert!(info("number").disabled);
        assert_eq!(info("code").label, Some("コード"));
        assert!(!info("code").disabled);
        assert_eq!(info("label").label, Some("番号"));
        assert_eq!(info("unnamed").label, None);
        assert_eq!(info("note").label, Some("感想"));
        assert_eq!(info("search").label, Some("検索"));
    }

    #[test]
    fn accessible_states_distinguish_absent_and_false() {
        let screen = col([
            button("✓", 0)
                .checked(false)
                .accessibility_label("本を返す")
                .test_id("task"),
            button("すべて", 1)
                .selected(true)
                .disabled(true)
                .test_id("all"),
            button("未完了", 2).selected(false).test_id("open"),
            button("保存", 3).test_id("save"),
            text("読書記録")
                .single_line(Ellipsis::End)
                .heading()
                .test_id("title"),
            text("10 pt")
                .accessibility_label("10ポイント")
                .test_id("points"),
            image("shop", 100, 100)
                .accessibility_label("書店")
                .test_id("shop"),
            image("logo", 100, 100).test_id("logo"),
        ])
        .test_id("list");
        let info = |id| find(&screen, id).unwrap().accessibility();
        assert_eq!(info("task").label, Some("本を返す"));
        assert_eq!(info("task").checked, Some(false));
        assert_eq!(info("all").selected, Some(true));
        assert!(info("all").disabled);
        assert_eq!(info("open").selected, Some(false));
        assert_eq!(info("save").label, Some("保存"));
        assert_eq!(info("save").checked, None);
        assert_eq!(info("save").selected, None);
        assert!(!info("save").disabled);
        assert!(info("title").heading);
        assert_eq!(info("title").label, Some("読書記録"));
        assert!(!info("points").heading);
        assert_eq!(info("points").label, Some("10ポイント"));
        assert_eq!(info("shop").label, Some("書店"));
        assert_eq!(info("logo").label, None);
        assert_eq!(info("list"), Accessibility::default());
    }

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
