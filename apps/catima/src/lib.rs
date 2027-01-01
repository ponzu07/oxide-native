// SPDX-License-Identifier: GPL-3.0-or-later
mod ui;
mod wallet;

use oxide_native::prelude::Update;
use serde::{Deserialize, Serialize};
use wallet::{Card, Side, Wallet};

#[derive(Default, Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Page {
    #[default]
    Home,
    Recovery,
    Detail,
    Present,
    Share,
    ShareCode,
    Editor,
    Candidates,
    Discard,
    Format,
    Photos,
    PhotoDraft,
    Photo,
    Balance,
    Delete,
    Groups,
    GroupEdit,
    GroupDelete,
    Filters,
    Transfer,
    Preview,
}

#[derive(Serialize, Deserialize)]
struct Candidate {
    page: u32,
    format: String,
    value: String,
    card: Option<Card>,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type")]
enum Reply {
    Back,
    Opened,
    Scanned {
        value: String,
        format: String,
    },
    Candidates {
        entries: Vec<Candidate>,
    },
    Photo {
        key: String,
    },
    Incoming {
        data: Wallet,
        #[serde(default)]
        skipped: usize,
    },
    Validated,
    Merge,
    Notice {
        text: String,
    },
    Cancel,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct State {
    wallet: Wallet,
    page: Page,
    current: u32,
    draft: Card,
    #[serde(skip)]
    check_store: bool,
    #[serde(skip)]
    check_number: bool,
    side: Side,
    options: bool,
    query: String,
    #[serde(skip)]
    notes: wallet::NoteSearch,
    list_page: usize,
    group: String,
    archived: bool,
    starred: bool,
    order: u8,
    delta: String,
    original: String,
    new_group: String,
    incoming: Option<Wallet>,
    #[serde(skip_deserializing)]
    imported: bool,
    skipped: usize,
    preview_origin: Page,
    edit_origin: Page,
    zip_password: bool,
    protected_zip: bool,
    share_note: bool,
    share_balance: bool,
    pdf: bool,
    candidates: Vec<Candidate>,
    scan_origin: Page,
    dark: bool,
    wide: bool,
    large_text: bool,
    search_only: bool,
    today: String,
    now: i64,
    notice: String,
    effect: String,
    reply: Option<Reply>,
    scroll_key: u32,
}

#[derive(Clone)]
enum Msg {
    Back,
    Discard,
    New,
    Open(u32),
    Show(Page),
    Edit,
    Save,
    ToggleStar(u32),
    Archive,
    Remove,
    Search(String),
    ListPage(usize),
    Choose(usize),
    Filter(String),
    Starred,
    Archived,
    Sort(u8),
    Store(String),
    StoreFocus(bool),
    Number(String),
    NumberFocus(bool),
    Code(String),
    Format(&'static str),
    Side(Side),
    ViewPhoto(Side),
    Detach,
    Encoding,
    Note(String),
    Color(u32),
    Balance(String),
    Currency(String),
    Start(String),
    End(String),
    Options(bool),
    ToggleGroup(String),
    Delta(String),
    Adjust(bool),
    CreateGroup,
    Group(String),
    GroupName(String),
    Rename,
    DeleteGroup,
    Request(&'static str),
    ProtectZip(bool),
    ShareNote,
    ShareBalance,
    Import,
}

impl State {
    fn show(&mut self, page: Page) {
        self.page = page;
        self.notice.clear();
        self.scroll_key = self.scroll_key.wrapping_add(1);
    }

    fn modified(&self) -> bool {
        !self.new_group.is_empty()
            || match self.wallet.get(self.draft.id) {
                Some(original) => original != &self.draft,
                None => self.draft != self.blank(),
            }
    }

    fn discard(&mut self) {
        self.draft = Card::default();
        self.new_group.clear();
        self.show(self.edit_origin);
    }

    fn back(&mut self) {
        let dest = match self.page {
            Page::Home if !self.query.is_empty() => {
                self.query.clear();
                self.list_page = 0;
                Page::Home
            }
            Page::Home => return self.filter(String::new(), false, false),
            Page::Balance | Page::Delete | Page::Present | Page::Photo | Page::Share => {
                Page::Detail
            }
            Page::ShareCode => Page::Share,
            Page::Editor if self.modified() => Page::Discard,
            Page::Editor => return self.discard(),
            Page::Format | Page::Photos | Page::Discard => Page::Editor,
            Page::PhotoDraft => Page::Photos,
            Page::GroupEdit => Page::Groups,
            Page::GroupDelete => Page::GroupEdit,
            Page::Candidates => {
                self.candidates.clear();
                self.scan_origin
            }
            Page::Preview => {
                self.incoming = None;
                self.preview_origin
            }
            _ => Page::Home,
        };
        self.show(dest);
    }

    fn open(&mut self, id: u32) {
        if let Some(card) = self.wallet.get_mut(id) {
            self.current = id;
            card.lastused = self.now;
            self.show(Page::Detail);
        }
    }

    fn filter(&mut self, group: String, archived: bool, starred: bool) {
        self.list_page = 0;
        self.group = group;
        self.archived = archived;
        self.starred = starred;
        self.show(Page::Home);
    }

    fn edit(&mut self, card: Card) {
        self.edit_origin = self.page;
        self.draft = card;
        self.check_store = false;
        self.check_number = false;
        self.side = Side::Front;
        self.options = false;
        self.new_group.clear();
        self.show(Page::Editor);
    }

    fn add_draft_group(&mut self) {
        let name = self.new_group.trim();
        if name.is_empty() {
            self.notice = "グループ名を入力してください".into();
            return;
        }
        if !self.draft.groups.iter().any(|group| group == name) {
            self.draft.groups.push(name.to_owned());
        }
        self.new_group.clear();
    }

    fn save(&mut self) {
        if !self.new_group.trim().is_empty() {
            self.add_draft_group();
        }
        match self.wallet.save(self.draft.clone()) {
            Ok(id) => {
                self.draft = Card::default();
                self.new_group.clear();
                self.open(id);
            }
            Err(error) => {
                self.options =
                    !self.draft.store.trim().is_empty() && !self.draft.cardid.trim().is_empty();
                self.show(Page::Editor);
                self.notice = error;
            }
        }
    }

    fn apply_code(&mut self, value: String, format: String) {
        match self.page {
            Page::Photos => self.show(Page::Editor),
            Page::Editor => {}
            _ => self.edit(self.blank()),
        }
        if !matches!(self.draft.barcodeencoding.as_str(), "UTF-8" | "ISO-8859-1")
            || value.chars().any(|ch| u32::from(ch) > 255)
        {
            self.draft.barcodeencoding = "UTF-8".into();
        }
        if self.draft.cardid.is_empty() {
            // Codabarの両端の記号は会員番号から外し、提示するバーには残す。
            let guards = ['A', 'B', 'C', 'D'];
            if format == "CODABAR"
                && value.len() > 2
                && value.starts_with(guards)
                && value.ends_with(guards)
            {
                self.draft.cardid = value[1..value.len() - 1].into();
                self.draft.barcodeid = value;
            } else {
                self.draft.cardid = value;
                self.draft.barcodeid.clear();
            }
        } else if self.draft.cardid == value {
            self.draft.barcodeid.clear();
        } else {
            self.draft.barcodeid = value;
        }
        self.draft.barcodetype = format;
    }

    fn receive(&mut self, reply: Reply) {
        let effect = std::mem::take(&mut self.effect);
        let scanning = matches!(effect.as_str(), "scan" | "image" | "pdf" | "scanPhoto");
        match reply {
            Reply::Back => self.back(),
            Reply::Opened if effect == "open" => self.open(self.current),
            Reply::Scanned { value, format } if scanning => self.apply_code(value, format),
            Reply::Candidates { entries } if scanning && !entries.is_empty() => {
                self.candidates = entries;
                self.scan_origin = self.page;
                self.show(Page::Candidates);
            }
            Reply::Photo { key }
                if self.page == Page::Photos
                    && matches!(effect.as_str(), "photoFile" | "photoCamera") =>
            {
                self.draft.photos.insert(self.side, key);
                self.show(Page::PhotoDraft);
            }
            Reply::Incoming { data, skipped } => {
                self.skipped = skipped;
                self.preview_origin = self.page;
                self.incoming = Some(data);
                self.show(Page::Preview);
            }
            Reply::Validated if effect == "validate" && self.page == Page::Editor => self.save(),
            Reply::Merge if effect == "merge" && self.page == Page::Preview => {
                update(self, Msg::Import);
            }
            Reply::Notice { text } => {
                if effect == "validate" {
                    self.options = false;
                    self.show(Page::Editor);
                }
                self.notice = text;
            }
            _ => {}
        }
    }

    fn blank(&self) -> Card {
        Card {
            // 新規入力では0をヒントだけに表示し、空欄で保存したときに0にする。
            balance: String::new(),
            groups: (!self.group.is_empty())
                .then(|| self.group.clone())
                .into_iter()
                .collect(),
            starstatus: self.starred,
            ..Card::default()
        }
    }
}

fn update(s: &mut State, msg: Msg) -> Update {
    // 入力欄だけの変更なら、最後の文字が保存ボタンを押している間に届いても受け付ける。
    let focus = matches!(msg, Msg::StoreFocus(_) | Msg::NumberFocus(_));
    let draft = s.notice.is_empty()
        && !(s.check_store && matches!(msg, Msg::Store(_)))
        && !(s.check_number && matches!(msg, Msg::Number(_)))
        && matches!(
            msg,
            Msg::Store(_)
                | Msg::Number(_)
                | Msg::Code(_)
                | Msg::Note(_)
                | Msg::Balance(_)
                | Msg::Currency(_)
                | Msg::Start(_)
                | Msg::End(_)
                | Msg::Delta(_)
                | Msg::GroupName(_)
        );
    if !focus {
        s.imported = false;
        s.notice.clear();
    }
    // 検索中以外の操作ではカードが変わり得る。以前のメモは残さない。
    if !matches!(&msg, Msg::Search(q) if !q.trim().is_empty()) {
        s.notes = Default::default();
    }
    match msg {
        Msg::Back => s.back(),
        Msg::Discard => s.discard(),
        Msg::Show(page) => {
            if page == Page::Share {
                s.share_note = false;
                s.share_balance = false;
            }
            if page == Page::Balance {
                s.delta.clear();
            }
            s.show(page);
        }
        Msg::Search(q) => {
            s.list_page = 0;
            s.query = q;
            s.scroll_key = s.scroll_key.wrapping_add(1);
        }
        Msg::ListPage(index) => {
            s.list_page = index;
            s.show(Page::Home);
        }
        Msg::Filter(group) => s.filter(group, false, false),
        Msg::Starred => s.filter(String::new(), false, true),
        Msg::Archived => s.filter(String::new(), true, false),
        Msg::Sort(order) => {
            s.order = order;
            s.list_page = 0;
            s.show(Page::Home);
        }
        Msg::New => s.edit(s.blank()),
        Msg::Choose(index) => {
            if index < s.candidates.len() {
                let item = s.candidates.swap_remove(index);
                s.candidates.clear();
                s.show(s.scan_origin);
                if let Some(card) = item.card {
                    s.receive(Reply::Incoming {
                        data: Wallet {
                            cards: vec![card],
                            groups: vec![],
                        },
                        skipped: 0,
                    });
                } else {
                    s.apply_code(item.value, item.format);
                }
            }
        }
        Msg::Open(id) => {
            s.current = id;
            s.effect = "open".into();
        }
        Msg::Edit => {
            if let Some(card) = s.wallet.get(s.current) {
                s.edit(card.clone());
            }
        }
        Msg::Save => s.effect = "validate".into(),
        Msg::StoreFocus(active) => s.check_store = !active,
        Msg::NumberFocus(active) => s.check_number = !active,
        Msg::Store(text) => s.draft.store = text,
        Msg::Number(text) => s.draft.cardid = text,
        Msg::Code(text) => s.draft.barcodeid = text,
        Msg::Side(side) => s.side = side,
        Msg::ViewPhoto(side) => {
            s.side = side;
            s.show(Page::Photo);
        }
        Msg::Detach => {
            s.draft.photos.remove(&s.side);
        }
        Msg::Format(name) => {
            s.draft.barcodetype = name.into();
            s.show(Page::Editor);
        }
        Msg::Encoding => {
            s.draft.barcodeencoding = if s.draft.barcodeencoding == "UTF-8" {
                "ISO-8859-1"
            } else {
                "UTF-8"
            }
            .into()
        }
        Msg::Color(color) => s.draft.headercolor = color as i32,
        Msg::Note(text) => s.draft.note = text,
        Msg::Balance(text) => s.draft.balance = text,
        Msg::Currency(text) => s.draft.balancetype = text,
        Msg::Start(text) => s.draft.validfrom = text,
        Msg::End(text) => s.draft.expiry = text,
        Msg::Options(options) => {
            s.options = options;
            s.show(Page::Editor);
        }
        Msg::ToggleGroup(group) => {
            let groups = &mut s.draft.groups;
            if groups.contains(&group) {
                groups.retain(|g| g != &group);
            } else {
                groups.push(group);
            }
        }
        Msg::ToggleStar(id) => {
            if let Some(card) = s.wallet.get_mut(id) {
                card.starstatus = !card.starstatus;
            }
        }
        Msg::Archive => {
            if let Some(card) = s.wallet.get_mut(s.current) {
                card.archive = !card.archive;
                let archive = card.archive;
                s.show(Page::Home);
                s.notice = if archive {
                    "アーカイブしました"
                } else {
                    "一覧に戻しました"
                }
                .into();
            }
        }
        Msg::Remove => {
            s.wallet.cards.retain(|c| c.id != s.current);
            s.current = 0;
            if s.wallet.cards.is_empty() {
                s.query.clear();
                s.filter(String::new(), false, false);
            } else {
                s.show(Page::Home);
            }
            s.notice = "カードを削除しました".into();
        }
        Msg::Delta(value) => s.delta = value,
        Msg::Adjust(subtract) => {
            let amount = s.delta.trim();
            if amount.is_empty() || amount.starts_with(['-', '+']) {
                s.notice = "増減する数値を入力してください".into();
            } else if let Some(card) = s.wallet.get_mut(s.current) {
                let value = if subtract {
                    format!("-{amount}")
                } else {
                    amount.into()
                };
                match card.adjust(&value) {
                    Ok(()) => s.show(Page::Detail),
                    Err(error) => s.notice = error,
                }
            }
        }
        Msg::Group(name) => {
            s.original = name.clone();
            s.new_group = name;
            s.show(Page::GroupEdit);
        }
        Msg::GroupName(name) => s.new_group = name,
        Msg::CreateGroup => s.add_draft_group(),
        Msg::Rename | Msg::DeleteGroup => {
            let deleting = matches!(msg, Msg::DeleteGroup);
            let name = if deleting { "" } else { s.new_group.trim() };
            if !deleting && name.is_empty() {
                s.notice = "グループ名を入力してください".into();
            } else {
                match s.wallet.rename_group(&s.original, name) {
                    Ok(()) => {
                        if !s.original.is_empty() && s.group == s.original {
                            s.group = name.into();
                        }
                        s.show(Page::Groups);
                    }
                    Err(e) => s.notice = e,
                }
            }
        }
        Msg::Request(action) => s.effect = action.into(),
        Msg::ProtectZip(enabled) => s.protected_zip = enabled && s.zip_password,
        Msg::ShareNote => s.share_note = !s.share_note,
        Msg::ShareBalance => s.share_balance = !s.share_balance,
        Msg::Import => {
            if let Some(incoming) = &s.incoming {
                match s.wallet.merge(incoming.clone()) {
                    Ok(n) => {
                        let duplicates = incoming.cards.len() - n;
                        s.incoming = None;
                        s.imported = true;
                        match s.preview_origin {
                            Page::Home | Page::Transfer => {
                                s.query.clear();
                                s.filter(String::new(), false, false);
                            }
                            Page::Photos | Page::Discard => s.show(Page::Editor),
                            origin => s.show(origin),
                        }
                        s.notice = if duplicates == 0 {
                            format!("{n}件のカードを追加しました")
                        } else {
                            format!("追加{n}件、登録済み{duplicates}件")
                        };
                    }
                    Err(e) => s.notice = e,
                }
            }
        }
    }
    if focus {
        Update::ViewOnly
    } else if draft {
        Update::Draft
    } else {
        Update::Render
    }
}

fn restore(mut state: State) -> State {
    if let Some(reply) = state.reply.take() {
        state.receive(reply);
    }
    state
}

fn snapshot(s: &State) -> &State {
    s
}

oxide_native::app!(State, update, ui::view, snapshot, restore);
