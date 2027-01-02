// SPDX-License-Identifier: GPL-3.0-or-later
use super::{
    Msg, Page, State,
    wallet::{Card, FORMATS, Side},
};
use oxide_native::prelude::*;

type V = View<Msg>;
const WHITE: u32 = 0xffffffff;
const BLACK: u32 = 0xff000000;
struct Theme {
    ink: u32,
    sub: u32,
    accent: u32,
    on_accent: u32,
    selected: u32,
    on_selected: u32,
    soft: u32,
    base: u32,
}
const LIGHT: Theme = Theme {
    ink: 0xff211c20,
    sub: 0xff695c5c,
    accent: 0xffa43238,
    on_accent: WHITE,
    selected: 0xffffdcd8,
    on_selected: 0xff71191e,
    soft: 0xfff6efee,
    base: 0xfffffbfa,
};
const DARK: Theme = Theme {
    ink: 0xfff8eff0,
    sub: 0xffdcc1c1,
    accent: 0xffffb4ac,
    on_accent: 0xff680013,
    selected: 0xff64282d,
    on_selected: 0xffffdad6,
    soft: 0xff34292c,
    base: 0xff191315,
};
const COLORS: [(u32, &str); 10] = [
    (0xff006a66, "青緑"),
    (0xff663db0, "紫"),
    (0xff775548, "茶"),
    (0xffb3105d, "紅"),
    (0xff15519c, "青"),
    (0xff297d49, "緑"),
    (0xff386878, "藍"),
    (0xffb53e34, "赤"),
    (0xff90571b, "橙"),
    (0xff393947, "墨"),
];

fn format_name(value: &str) -> String {
    match value {
        "" => "なし".to_owned(),
        "QR_CODE" => "QRコード".to_owned(),
        name => name.replace('_', " "),
    }
}

// 一覧だけ表示量を制限する。検索、詳細、書き出しには元の文字列を使う。
fn summary(value: &str, limit: usize) -> String {
    let mut chars = value.chars();
    let mut result = chars
        .by_ref()
        .take(limit)
        .map(|ch| if ch.is_whitespace() { ' ' } else { ch })
        .collect::<String>();
    if chars.next().is_some() {
        result.push_str("...");
    }
    result
}

fn amount(card: &Card) -> String {
    let unit = if card.balancetype.is_empty() {
        "pt"
    } else {
        &card.balancetype
    };
    format!("{} {unit}", card.balance)
}

fn luminance(bg: u32) -> f32 {
    let linear = |byte: u32| {
        let c = (byte & 255) as f32 / 255.;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * linear(bg >> 16) + 0.7152 * linear(bg >> 8) + 0.0722 * linear(bg)
}

fn contrast(bg: u32) -> u32 {
    let l = luminance(bg) + 0.05;
    if l / 0.05 >= 1.05 / l { BLACK } else { WHITE }
}

// 長い店名は両端を残し、末尾の支店名が違うカードを選べるようにする。
fn store_label(store: &str, half: usize) -> String {
    let chars = store
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c });
    if chars.clone().nth(half * 2).is_none() {
        return chars.collect();
    }
    let mut label = chars.clone().take(half).collect::<String>();
    label.push('…');
    label.extend(chars.rev().take(half).collect::<Vec<_>>().into_iter().rev());
    label
}

fn tile(card: &Card, today: &str, search_only: bool) -> V {
    let color = card.headercolor as u32 | 0xff000000;
    let fg = contrast(color);
    let star = if card.starstatus { "★ " } else { "" };
    let title = format!("{star}{}", store_label(&card.store, 48));
    let size = match title.chars().count() {
        0..=6 => 22.,
        7..=11 => 17.,
        _ => 14.,
    };
    if search_only {
        return button(title, Msg::Open(card.id))
            .size(size)
            .single_line(Ellipsis::Middle)
            .padding(10.)
            .padding_vertical(4.)
            .background(color)
            .color(fg)
            .bold()
            .radius(14.);
    }
    let meta = match card.status(today) {
        "" if card.balance != "0" => amount(card),
        "" if !card.groups.is_empty() => summary(&card.groups[0], 16),
        "" if card.barcodetype.is_empty() => "会員証".into(),
        "" => format_name(&card.barcodetype),
        status => status.into(),
    };
    let preview = format!("{star}{}", store_label(&card.store, 16));
    col([
        button(preview, Msg::Open(card.id))
            .accessibility_label(title)
            .grow()
            .size(size)
            .bold()
            .background(color)
            .color(fg)
            .padding(12.)
            .radius(18.),
        button(meta, Msg::Open(card.id))
            .size(13.)
            .color(fg)
            .background(color)
            .radius(18.),
    ])
    .grow()
    .stretch()
    .background(color)
    .radius(18.)
}

fn pairs(mut items: Vec<V>) -> Vec<V> {
    if items.len() % 2 == 1 {
        items.push(col([]).grow());
    }
    let mut iter = items.into_iter();
    let mut rows = vec![];
    while let (Some(a), Some(b)) = (iter.next(), iter.next()) {
        rows.push(row([a, b]).gap(10.).stretch());
    }
    rows
}

fn list(s: &State, content: Vec<V>) -> V {
    scroll(content)
        .stretch()
        .grow()
        .gap(10.)
        .scroll_key(s.scroll_key)
}

impl Theme {
    fn label(&self, title: impl ToString) -> V {
        text(title).color(self.ink).align_start()
    }

    fn hint(&self, title: impl ToString) -> V {
        self.label(title).size(14.).color(self.sub)
    }

    fn action(&self, title: impl ToString, msg: Msg) -> V {
        button(title, msg)
            .size(15.)
            .padding(10.)
            .bold()
            .radius(14.)
            .color(self.accent)
            .background(self.soft)
    }

    fn primary(&self, title: impl ToString, msg: Msg) -> V {
        self.action(title, msg)
            .color(self.on_accent)
            .background(self.accent)
    }

    fn choice(&self, title: impl ToString, msg: Msg, selected: bool) -> V {
        let b = self.action(title, msg).size(14.).selected(selected);
        if selected {
            b.background(self.selected).color(self.on_selected)
        } else {
            b.color(self.sub)
        }
    }

    fn chip(&self, title: impl ToString, msg: Msg, selected: bool) -> V {
        self.choice(title, msg, selected).grow()
    }

    fn field(&self, title: &str, value: &str, placeholder: &str, change: fn(String) -> Msg) -> V {
        self.labeled_field(
            title,
            input(value, placeholder, change)
                .accessibility_label(title)
                .focus_next(),
        )
    }

    fn labeled_field(&self, title: &str, field: V) -> V {
        col([
            self.hint(title).bold(),
            field
                .disable_fullscreen_input()
                .padding(12.)
                .background(self.soft)
                .radius(12.)
                .color(self.ink),
        ])
        .stretch()
        .gap(4.)
    }

    fn home(&self, s: &State) -> Vec<V> {
        const PAGE_SIZE: usize = 24;
        let cards = s
            .wallet
            .visible(&s.query, &s.notes, &s.group, s.archived, s.starred, s.order);
        let pages = cards.len().div_ceil(PAGE_SIZE);
        let page = s.list_page.min(pages.saturating_sub(1));
        let count = format!("{}件", cards.len());
        let title = if s.archived {
            "アーカイブ"
        } else {
            "Catima"
        };
        let title = self
            .label(title)
            .heading()
            .size(if s.archived { 21. } else { 29. })
            .bold();
        let sort = self
            .action("並べ替え", Msg::Show(Page::Filters))
            .padding(6.)
            .background(self.base);
        let menu = self
            .action("メニュー", Msg::Show(Page::Transfer))
            .padding(6.)
            .background(self.base);
        let search = row([
            search_input(&s.query, "店名・番号・メモを検索", Msg::Search)
                .grow()
                .padding(12.)
                .background(self.soft)
                .radius(20.)
                .color(self.ink),
            if s.query.is_empty() {
                self.hint(count).padding(10.)
            } else {
                self.action(format!("{count}  クリア"), Msg::Search(String::new()))
                    .background(self.base)
            },
        ]);
        let [all, star, group, archive] = [
            self.chip(
                "すべて",
                Msg::Filter(String::new()),
                !s.starred && !s.archived && s.group.is_empty(),
            )
            .padding(2.),
            self.choice("★", Msg::Starred, s.starred)
                .accessibility_label("お気に入り"),
            self.chip(
                if s.group.is_empty() {
                    "グループ".to_owned()
                } else {
                    summary(&s.group, 6)
                },
                Msg::Show(Page::Groups),
                !s.group.is_empty(),
            )
            .padding(2.),
            self.choice("保管", Msg::Archived, s.archived),
        ];
        let search_only = (s.wide || s.large_text) && s.search_only;
        let mut rows = if search_only && cards.is_empty() {
            vec![self.hint("該当するカードはありません").padding(8.)]
        } else if cards.is_empty() {
            let empty = s.wallet.cards.is_empty();
            let mut items = vec![
                col([
                    if empty {
                        button("＋", Msg::New).background(self.soft)
                    } else {
                        text("0")
                    }
                    .size(44.)
                    .color(self.accent)
                    .bold(),
                    if empty {
                        let label = "最初のカードを追加";
                        if s.large_text || s.wide {
                            button("カードを追加", Msg::New).accessibility_label(label)
                        } else {
                            button(label, Msg::New)
                        }
                        .background(self.soft)
                    } else {
                        text("該当するカードはありません")
                    }
                    .color(self.ink)
                    .size(19.)
                    .bold(),
                    text(if empty {
                        "カメラでコードを読み取るか、\nカード番号を入力してください。"
                    } else {
                        "絞り込みや検索条件を変えてください。"
                    })
                    .size(14.)
                    .color(self.sub),
                ])
                .padding(22.)
                .gap(12.)
                .background(self.soft)
                .radius(18.),
            ];
            if empty {
                items.push(self.action("バックアップから取り込む", Msg::Request("import")));
            }
            items
        } else {
            let single_match = cards.len() == 1 && !s.query.is_empty();
            let items = cards
                .into_iter()
                .skip(page * PAGE_SIZE)
                .take(PAGE_SIZE)
                .map(|c| tile(c, &s.today, search_only))
                .collect();
            if search_only {
                items
            } else if single_match {
                vec![row(items).stretch()]
            } else {
                pairs(items)
            }
        };
        let pager = (pages > 1).then(|| {
            row([
                if page > 0 {
                    self.action("前へ", Msg::ListPage(page - 1)).grow()
                } else {
                    col([]).grow()
                },
                text(format!("{} / {pages}", page + 1))
                    .color(self.sub)
                    .size(14.)
                    .grow(),
                if page + 1 < pages {
                    self.action("次へ", Msg::ListPage(page + 1)).grow()
                } else {
                    col([]).grow()
                },
            ])
            .gap(8.)
        });
        let actions = row([
            self.action("スキャン", Msg::Request("scan"))
                .background(self.selected),
            if s.large_text || s.wide {
                self.primary("カード追加", Msg::New)
                    .accessibility_label("＋ カードを追加")
                    .padding_horizontal(6.)
                    .grow()
            } else {
                self.primary("＋ カードを追加", Msg::New).grow()
            },
        ])
        .stretch()
        .gap(10.);
        // 縦向きで文字が大きいときは検索欄を固定し、操作ボタンを一覧と一緒にスクロールする。
        if s.large_text {
            let search = row([col([search]).grow().stretch()]).key(1);
            rows.extend(pager);
            if search_only {
                return vec![search, list(s, rows).gap(6.)];
            }
            let mut content = vec![
                row([sort.grow(), menu.grow()]).stretch().gap(6.),
                row([all, star.grow().padding(2.)]).stretch().gap(6.),
                row([
                    group.single_line(Ellipsis::Middle),
                    archive.grow().padding(2.),
                ])
                .stretch()
                .gap(6.),
            ];
            content.extend(rows);
            return vec![title.size(23.), search, list(s, content).gap(6.), actions];
        }
        let heading = if s.wide {
            col([
                title.size(20.),
                row([sort.grow().padding(3.), menu.grow().padding(3.)])
                    .stretch()
                    .gap(6.),
            ])
            .stretch()
            .padding_horizontal(5.)
            .gap(2.)
        } else {
            row([title.grow(), sort, menu])
        };
        let filters = row([all, star, group, archive]).stretch().gap(5.);
        let results = if search_only {
            rows.extend(pager);
            vec![list(s, rows).gap(6.)]
        } else {
            let mut panel = vec![list(s, rows)];
            panel.extend(pager);
            panel
        };
        // 回転しても検索欄の親を変えない。横画面は検索欄以外の操作だけをスクロールする。
        if s.wide {
            let mut controls = vec![search];
            if !search_only {
                controls.push(scroll([heading, filters]).grow().stretch().gap(6.));
                controls.push(actions);
            }
            return vec![
                row([
                    col(controls).grow().stretch().gap(6.),
                    col(results).grow().stretch().gap(10.),
                ])
                .key(1)
                .grow()
                .stretch()
                .gap(16.),
            ];
        }
        let mut page = vec![
            heading,
            row([col([search]).grow().stretch()]).key(1),
            filters,
        ];
        page.extend(results);
        page.push(actions);
        page
    }

    fn heading(&self, title: &str) -> V {
        row([
            self.action("戻る", Msg::Back).background(self.base),
            self.label(title).heading().grow().bold().size(22.),
        ])
        .gap(8.)
    }

    fn editor(&self, s: &State) -> Vec<V> {
        let c = &s.draft;
        let mut rows = if s.options {
            let mut options = vec![
                self.field("残高", &c.balance, "0", Msg::Balance),
                self.field(
                    "通貨コード",
                    &c.balancetype,
                    "ポイントなら空欄 / JPY",
                    Msg::Currency,
                ),
                self.field("有効開始日", &c.validfrom, "YYYY-MM-DD", Msg::Start),
                self.field("有効期限", &c.expiry, "YYYY-MM-DD", Msg::End),
                self.hint("グループ").bold(),
            ];
            let mut groups = s.wallet.groups.clone();
            for g in &c.groups {
                if !groups.contains(g) {
                    groups.push(g.clone());
                }
            }
            options.extend(pairs(
                groups
                    .into_iter()
                    .map(|g| {
                        let selected = c.groups.contains(&g);
                        self.chip(
                            if selected {
                                format!("✓ {}", summary(&g, 24))
                            } else {
                                summary(&g, 24)
                            },
                            Msg::ToggleGroup(g),
                            selected,
                        )
                    })
                    .collect(),
            ));
            options.push(
                row([
                    input(&s.new_group, "新しいグループ", Msg::GroupName)
                        .disable_fullscreen_input()
                        .accessibility_label("新しいグループ")
                        .on_submit(Msg::CreateGroup)
                        .padding(12.)
                        .grow()
                        .background(self.soft)
                        .color(self.ink)
                        .radius(12.),
                    self.action("追加", Msg::CreateGroup),
                ])
                .gap(8.),
            );
            options.push(self.action(format!("文字コード   {}", c.barcodeencoding), Msg::Encoding));
            options
        } else {
            vec![
                self.labeled_field(
                    if s.check_store && c.store.trim().is_empty() {
                        "店名が未入力です"
                    } else {
                        "店名"
                    },
                    input(&c.store, "店名またはカード名", Msg::Store)
                        .accessibility_label("店名")
                        .on_focus_change(Msg::StoreFocus)
                        .focus_next(),
                ),
                self.labeled_field(
                    if s.check_number && c.cardid.trim().is_empty() {
                        "カード番号が未入力です"
                    } else {
                        "カード番号"
                    },
                    identifier_input(&c.cardid, "会員番号", "例 0012-AB", Msg::Number)
                        .on_focus_change(Msg::NumberFocus)
                        .focus_next(),
                ),
                self.action(
                    format!("バーコード形式    {}  ›", format_name(&c.barcodetype)),
                    Msg::Show(Page::Format),
                )
                .background(self.selected),
                row([
                    self.action("スキャン", Msg::Request("scan")).grow(),
                    self.action("画像から読取", Msg::Request("image")).grow(),
                ])
                .gap(8.),
                self.labeled_field(
                    "バーコードの値",
                    identifier_input(
                        &c.barcodeid,
                        "バーコードの値",
                        "空欄ならカード番号と同じ",
                        Msg::Code,
                    )
                    .focus_next(),
                ),
                self.labeled_field(
                    "メモ",
                    text_area(&c.note, "メモを入力", Msg::Note).accessibility_label("メモ"),
                ),
                self.action("写真・アイコン", Msg::Show(Page::Photos)),
                self.hint("カードの色").bold(),
            ]
        };
        if !s.options && s.pdf {
            rows.insert(4, self.action("PDFから読取", Msg::Request("pdf")));
        }
        if !s.options {
            for palette in COLORS.chunks(5) {
                rows.push(
                    row(palette.iter().map(|&(color, name)| {
                        button(
                            if color == c.headercolor as u32 {
                                format!("✓ {name}")
                            } else {
                                name.to_owned()
                            },
                            Msg::Color(color),
                        )
                        .grow()
                        .background(color)
                        .color(contrast(color))
                        .size(13.)
                        .padding(4.)
                        .radius(16.)
                        .bold()
                    }))
                    .gap(6.),
                );
            }
        }
        let title = if c.id == 0 {
            "カードを追加"
        } else {
            "カードを編集"
        };
        if s.wide || s.large_text {
            // キーボードの開閉で入力先が外れないよう、見出しも入力欄と一緒にスクロールする。
            rows.insert(0, self.label(title).heading().bold().size(20.));
            let switch = if s.options {
                self.action("カード", Msg::Options(false))
            } else {
                self.action("残高など", Msg::Options(true))
                    .accessibility_label("残高・期限・グループ")
            };
            let back = self.action("戻る", Msg::Back).padding(4.);
            let switch = switch.padding(4.);
            let save = self.primary("保存", Msg::Save).padding(4.);
            if s.wide {
                // 横向きではキーボードの上に入力行を残し、操作は右側にまとめる。
                let actions = if s.search_only {
                    row([back, switch, save]).gap(4.)
                } else {
                    col([back, switch, save]).stretch().gap(8.)
                };
                return vec![
                    row([list(s, rows), col([actions])])
                        .grow()
                        .stretch()
                        .gap(8.),
                ];
            }
            let actions = row([back, switch.grow(), save]).stretch().gap(6.);
            return vec![list(s, rows), actions];
        }
        vec![
            self.heading(title),
            row([
                self.chip("カード", Msg::Options(false), !s.options),
                self.chip("残高・期限・グループ", Msg::Options(true), s.options),
            ])
            .gap(8.),
            list(s, rows),
            self.primary("保存", Msg::Save),
        ]
    }

    fn detail(&self, s: &State, c: &Card) -> Vec<V> {
        let color = c.headercolor as u32 | 0xff000000;
        let fg = contrast(color);
        let mut rows = vec![
            col([
                self.label(&c.store).heading().color(fg).size(24.).bold(),
                self.label(&c.cardid).size(20.).color(fg),
            ])
            .stretch()
            .padding(18.)
            .gap(8.)
            .background(color)
            .radius(18.),
        ];
        if c.can_present() {
            rows.push(
                self.action(
                    format!("{} を表示", format_name(&c.barcodetype)),
                    Msg::Show(Page::Present),
                )
                .background(self.selected),
            );
        } else if !c.barcodetype.is_empty() {
            rows.push(self.hint(format!(
                "{} / {}は提示できません。番号と形式は保存されています。",
                format_name(&c.barcodetype),
                c.barcodeencoding
            )));
            if !c.barcodeid.is_empty() && c.barcodeid != c.cardid {
                rows.push(self.label(&c.barcodeid));
            }
        }
        if !c.photos.is_empty() {
            rows.push(
                row(c
                    .photos
                    .keys()
                    .map(|&side| self.action(side.title(), Msg::ViewPhoto(side)).grow()))
                .gap(8.),
            );
        }
        rows.push(
            row([
                self.label(amount(c)).size(22.).bold().grow(),
                self.action("残高を変更", Msg::Show(Page::Balance)),
            ])
            .gap(8.),
        );
        if !c.validfrom.is_empty() {
            rows.push(self.hint(format!("有効開始日   {}", c.validfrom)));
        }
        if !c.expiry.is_empty() {
            rows.push(self.hint(format!("有効期限   {}", c.expiry)));
        }
        if !c.status(&s.today).is_empty() {
            rows.push(self.label(c.status(&s.today)).color(self.accent).bold());
        }
        if !c.groups.is_empty() {
            rows.push(self.hint(c.groups.join(" / ")));
        }
        if !c.note.is_empty() {
            rows.push(
                self.label(&c.note)
                    .selectable()
                    .padding(12.)
                    .background(self.soft)
                    .radius(14.),
            );
        }
        // 大きな文字では短いボタンを内容の幅に合わせ、長い名前に残りを渡す。
        let short = |button: V| if s.large_text { button } else { button.grow() };
        rows.push(
            row([
                self.action("番号をコピー", Msg::Request("copy")).grow(),
                short(self.action("共有", Msg::Show(Page::Share))),
            ])
            .gap(8.),
        );
        rows.push(
            row([
                self.action(
                    if c.archive {
                        "一覧に戻す"
                    } else {
                        "アーカイブ"
                    },
                    Msg::Archive,
                )
                .grow(),
                short(self.action("削除", Msg::Show(Page::Delete))),
            ])
            .gap(8.),
        );
        vec![
            row([
                self.action("戻る", Msg::Back),
                if s.large_text {
                    col([]).grow()
                } else {
                    self.label("カード").size(20.).grow().bold()
                },
                self.action(if c.starstatus { "★" } else { "☆" }, Msg::ToggleStar(c.id))
                    .accessibility_label(if c.starstatus {
                        "お気に入りから外す"
                    } else {
                        "お気に入りに追加"
                    })
                    .size(24.),
                self.action("編集", Msg::Edit),
            ])
            .gap(6.),
            list(s, rows),
        ]
    }

    fn photos(&self, s: &State) -> Vec<V> {
        let mut rows = vec![
            row(Side::ALL.map(|side| self.chip(side.title(), Msg::Side(side), side == s.side)))
                .gap(6.),
        ];
        let attached = s.draft.photos.get(&s.side);
        if let Some(key) = attached {
            rows.push(col([
                image(key, 192, 112).accessibility_label(format!("{}のプレビュー", s.side.title()))
            ]));
            rows.push(self.primary(
                format!("{}を表示", s.side.title()),
                Msg::Show(Page::PhotoDraft),
            ));
        } else {
            rows.push(self.hint(format!("{}の写真はありません。", s.side.title())));
        }
        rows.push(
            row([
                self.action("写真を選ぶ", Msg::Request("photoFile")).grow(),
                self.action("撮影する", Msg::Request("photoCamera")).grow(),
            ])
            .gap(8.),
        );
        if attached.is_some() {
            rows.push(self.action("この写真からコードを読み取る", Msg::Request("scanPhoto")));
            rows.push(self.action("この写真を外す", Msg::Detach));
        }
        rows.push(self.hint("変更はカードの保存時に反映されます。"));
        vec![
            self.heading("写真・アイコン"),
            list(s, rows),
            self.primary("編集に戻る", Msg::Back),
        ]
    }

    fn transfer(&self, s: &State) -> Vec<V> {
        let mut rows = vec![self.label("カードを取り込む").size(18.).bold()];
        let image = self.action("画像から読取", Msg::Request("image"));
        rows.push(if s.pdf {
            row([
                image.grow(),
                self.action("PDFから読取", Msg::Request("pdf")).grow(),
            ])
            .gap(8.)
        } else {
            image
        });
        rows.push(self.action("共有リンクを貼り付け", Msg::Request("paste")));
        rows.push(self.action("ファイルから取り込む", Msg::Request("import")));
        rows.push(self.hint("CatimaのZIP・CSV、FidMeのZIP、Voucher VaultのJSON、PKPassに対応。"));
        if !s.zip_password {
            rows.push(self.hint("パスワード付きZIPはAndroidのAPKで開けます。"));
        }
        rows.push(self.label("バックアップ").size(18.).bold());
        if s.zip_password {
            rows.push(
                row([
                    self.chip("通常", Msg::ProtectZip(false), !s.protected_zip),
                    self.chip("パスワード付き", Msg::ProtectZip(true), s.protected_zip),
                ])
                .gap(8.),
            );
        }
        rows.push(
            row([
                self.primary("ZIPを保存", Msg::Request("saveBackup")).grow(),
                self.action("ZIPを共有", Msg::Request("export")).grow(),
            ])
            .gap(8.),
        );
        rows.push(self.hint(if s.protected_zip {
            "復元にはパスワードが必要です。アプリには保存されません。"
        } else {
            "ZIPは暗号化されません。カード情報や写真を含むため、保存先や共有先を確認してください。"
        }));
        vec![self.heading("メニュー"), list(s, rows)]
    }

    fn share(&self, s: &State, c: &Card) -> Vec<V> {
        let mut rows = vec![self.label(&c.store).bold().size(22.), self.label(&c.cardid)];
        if !c.barcodeid.is_empty() && c.barcodeid != c.cardid {
            rows.push(self.hint(format!("コードの値   {}", c.barcodeid)));
        }
        rows.push(
            self.hint("店名、番号、コード、色、有効期間を共有します。写真とグループは含みません。"),
        );
        if !c.note.is_empty() {
            rows.push(self.action(
                if s.share_note {
                    "✓ メモを含める"
                } else {
                    "メモを含める"
                },
                Msg::ShareNote,
            ));
            if s.share_note {
                rows.push(self.hint(&c.note));
            }
        }
        if c.balance != "0" || !c.balancetype.is_empty() {
            rows.push(self.action(
                if s.share_balance {
                    "✓ 残高を含める"
                } else {
                    "残高を含める"
                },
                Msg::ShareBalance,
            ));
            if s.share_balance {
                rows.push(self.label(amount(c)));
            }
        }
        rows.push(self.hint(
            "リンクやQRコードを受け取った人はカードを登録できます。共有先を確認してください。",
        ));
        rows.push(self.action("QRコードで渡す", Msg::Show(Page::ShareCode)));
        rows.push(self.primary("共有リンクを送る", Msg::Request("share")));
        vec![self.heading("カードを共有"), list(s, rows)]
    }

    fn card_page(&self, s: &State) -> Vec<V> {
        let Some(c) = s.wallet.get(s.current) else {
            return self.home(s);
        };
        match s.page {
            Page::Share => self.share(s, c),
            Page::ShareCode => vec![
                list(
                    s,
                    vec![
                        text("カード共有用QRコード")
                            .heading()
                            .bold()
                            .size(19.)
                            .color(self.ink),
                        text(&c.store).size(17.).color(self.ink),
                        self.hint("受け取る端末のCatimaで読み取ってください。"),
                    ],
                ),
                self.primary("閉じる", Msg::Back),
            ],
            Page::Present => vec![
                list(
                    s,
                    vec![
                        text(&c.store).heading().bold().size(22.).color(self.ink),
                        text(if c.barcodeid.is_empty() {
                            &c.cardid
                        } else {
                            &c.barcodeid
                        })
                        .color(self.ink)
                        .size(19.),
                        text(format_name(&c.barcodetype)).color(self.sub).size(14.),
                    ],
                ),
                self.primary("閉じる", Msg::Back),
            ],
            Page::Delete => vec![
                self.heading("カードを削除"),
                list(
                    s,
                    vec![
                        self.label(&c.store).size(22.).bold(),
                        self.hint("このカードを削除すると元に戻せません。"),
                    ],
                ),
                self.primary("削除する", Msg::Remove),
            ],
            Page::Balance => vec![
                self.heading("残高を変更"),
                list(
                    s,
                    vec![
                        self.label(&c.store).size(22.).bold(),
                        self.label(amount(c)).size(32.).bold(),
                        self.field("増減する金額・ポイント", &s.delta, "0", Msg::Delta),
                        row([
                            self.action("差し引く", Msg::Adjust(true)).grow(),
                            self.primary("加算する", Msg::Adjust(false)).grow(),
                        ])
                        .gap(10.),
                    ],
                ),
            ],
            _ => self.detail(s, c),
        }
    }

    fn candidates(&self, s: &State) -> Vec<V> {
        let rows = s
            .candidates
            .iter()
            .enumerate()
            .map(|(index, item)| {
                let page = if item.page > 0 {
                    format!("{}ページ / ", item.page)
                } else {
                    String::new()
                };
                let title = format!("{page}{}", format_name(&item.format));
                let value = summary(&item.value, 72);
                self.action(format!("{title}\n{value}"), Msg::Choose(index))
            })
            .collect();
        vec![self.heading("コードを選択"), list(s, rows)]
    }

    fn groups(&self, s: &State) -> Vec<V> {
        let mut groups = vec![self.action("すべてのカード", Msg::Filter(String::new()))];
        groups.extend(s.wallet.groups.iter().map(|g| {
            let count = s
                .wallet
                .cards
                .iter()
                .filter(|c| !c.archive && c.groups.contains(g))
                .count();
            row([
                self.action(format!("{g}   {count}"), Msg::Filter(g.clone()))
                    .grow(),
                self.action("編集", Msg::Group(g.clone()))
                    .accessibility_label(format!("{g}を編集")),
            ])
            .gap(8.)
        }));
        vec![
            self.heading("グループ"),
            list(s, groups),
            self.primary("新しいグループ", Msg::Group(String::new())),
        ]
    }

    fn edit_group(&self, s: &State) -> Vec<V> {
        let mut rows = vec![
            self.field(
                "グループ名",
                &s.new_group,
                "グループ名を入力",
                Msg::GroupName,
            ),
            self.primary("保存", Msg::Rename),
        ];
        if !s.original.is_empty() {
            rows.push(self.action("グループを削除", Msg::Show(Page::GroupDelete)));
        }
        vec![self.heading("グループの設定"), list(s, rows)]
    }

    fn preview(&self, s: &State) -> Vec<V> {
        let Some(data) = &s.incoming else {
            return self.home(s);
        };
        let mut rows = vec![
            self.label(format!(
                "カード{}件・グループ{}件",
                data.cards.len(),
                data.groups.len()
            ))
            .bold(),
            self.hint("既存のカードを残して取り込みます。"),
        ];
        if s.skipped != 0 {
            rows.push(self.hint(format!("会員番号がない{}件は取り込みません。", s.skipped)));
        }
        let photos: usize = data.cards.iter().map(|card| card.photos.len()).sum();
        if photos != 0 {
            rows.push(self.hint(format!("写真・アイコン{photos}枚")));
        }
        let unsupported = data
            .cards
            .iter()
            .filter(|card| !card.barcodetype.is_empty() && !card.can_present())
            .count();
        if unsupported != 0 {
            rows.push(self.hint(format!(
                "{unsupported}件のコードは提示できません。番号と形式はそのまま取り込みます。"
            )));
        }
        for c in data.cards.iter().take(20) {
            let mut info = vec![self.label(summary(&c.store, 64)).bold()];
            if data.cards.len() == 1 {
                info.push(self.label(&c.cardid));
                if !c.barcodetype.is_empty() {
                    info.push(self.hint(format_name(&c.barcodetype)));
                }
                if !c.barcodeid.is_empty() && c.cardid != c.barcodeid {
                    info.push(self.hint(format!("コードの値   {}", c.barcodeid)));
                }
                if c.balance != "0" || !c.balancetype.is_empty() {
                    info.push(self.label(amount(c)));
                }
                if !c.expiry.is_empty() {
                    info.push(self.hint(format!("有効期限   {}", c.expiry)));
                }
                if !c.note.is_empty() {
                    info.push(self.hint(summary(&c.note, 360)));
                }
            }
            rows.push(
                col(info)
                    .stretch()
                    .gap(6.)
                    .background(self.soft)
                    .padding(12.)
                    .radius(14.),
            );
        }
        if data.cards.len() > 20 {
            rows.push(self.hint(format!("ほか{}件", data.cards.len() - 20)));
        }
        vec![
            self.heading("取り込み内容"),
            list(s, rows),
            self.primary("取り込む", Msg::Request("merge")),
        ]
    }

    fn contents(&self, s: &State) -> Vec<V> {
        match s.page {
            Page::Home => self.home(s),
            Page::Recovery => vec![
                self.label("Catima").heading().size(29.).bold(),
                list(
                    s,
                    vec![
                        self.hint(
                            "保存データは変更していません。端末の空き容量を確認して、もう一度お試しください。",
                        ),
                        self.primary("読み直す", Msg::Request("retry")),
                    ],
                ),
            ],
            Page::Detail | Page::Balance | Page::Delete | Page::Present | Page::Share | Page::ShareCode => self.card_page(s),
            Page::Editor => self.editor(s),
            Page::Candidates => self.candidates(s),
            Page::Discard => vec![
                self.heading("編集を終了"),
                list(
                    s,
                    vec![
                        self.label("保存していない変更があります。").size(18.).bold(),
                        self.primary("編集を続ける", Msg::Back),
                        self.action("破棄する", Msg::Discard),
                    ],
                ),
            ],
            Page::Photos => self.photos(s),
            Page::Photo | Page::PhotoDraft => vec![
                list(s, vec![text(s.side.title()).size(18.).bold().color(self.ink)]),
                self.primary("閉じる", Msg::Back),
            ],
            Page::Format => vec![
                self.heading("バーコード形式"),
                list(
                    s,
                    pairs(
                        FORMATS
                            .iter()
                            .map(|&name| {
                                self.chip(
                                    format_name(name),
                                    Msg::Format(name),
                                    name == s.draft.barcodetype,
                                )
                            })
                            .collect(),
                    ),
                ),
            ],
            Page::Filters => vec![
                self.heading("並べ替え"),
                list(
                    s,
                    ["店名順", "最近使った順", "有効期限順", "登録順"]
                        .into_iter()
                        .enumerate()
                        .map(|(i, title)| self.chip(title, Msg::Sort(i as u8), s.order == i as u8))
                        .collect(),
                ),
            ],
            Page::Groups => self.groups(s),
            Page::GroupEdit => self.edit_group(s),
            Page::GroupDelete => vec![
                self.heading("グループを削除"),
                list(
                    s,
                    vec![self.label(&s.original).bold(), self.hint("カードは削除されません。")],
                ),
                self.primary("削除する", Msg::DeleteGroup),
            ],
            Page::Transfer => self.transfer(s),
            Page::Preview => self.preview(s),
        }
    }

    fn screen(&self, s: &State) -> V {
        let progress = match s.effect.as_str() {
            "import" => "ファイルを読み込んでいます",
            "merge" => "カードを保存しています",
            "saveBackup" | "export" => "バックアップを作成しています",
            "pdf" | "image" | "scanPhoto" => "コードを読み取っています",
            "photoFile" | "photoCamera" => "写真を処理しています",
            _ => "",
        };
        if !progress.is_empty() {
            return col([
                text("Catima").heading().size(28.).bold().color(self.accent),
                text(progress).size(17.).color(self.ink),
            ])
            .grow()
            .gap(12.)
            .padding(20.)
            .background(self.base);
        }
        let mut children = self.contents(s);
        if !s.notice.is_empty() {
            // 通知が消えても検索欄の行を同じ位置に保つ。
            let index = if s.page == Page::Home && !s.wide && !(s.large_text && s.search_only) {
                2
            } else {
                1
            };
            children.insert(
                index,
                self.label(&s.notice)
                    .size(14.)
                    .padding(12.)
                    .color(self.accent)
                    .background(self.selected)
                    .radius(12.),
            );
        }
        let page = col(children)
            .grow()
            .stretch()
            .gap(10.)
            .padding(14.)
            .background(self.base);
        if s.page == Page::Home && s.large_text {
            page.padding_vertical(7.).gap(6.)
        } else if s.page == Page::Editor && s.wide && s.search_only {
            page.padding_vertical(3.)
        } else if (s.page == Page::Editor && (s.wide || s.large_text))
            || (s.page == Page::Home && s.wide && s.search_only)
        {
            page.padding_vertical(7.)
        } else {
            page
        }
    }
}

pub fn view(s: &State) -> V {
    if s.dark {
        DARK.screen(s)
    } else {
        LIGHT.screen(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ratio(a: u32, b: u32) -> f32 {
        let x = luminance(a) + 0.05;
        let y = luminance(b) + 0.05;
        x.max(y) / x.min(y)
    }
    #[test]
    fn text_is_legible_against_both_themes_and_custom_card_colors() {
        for theme in [LIGHT, DARK] {
            for background in [theme.base, theme.soft] {
                for text in [theme.ink, theme.sub, theme.accent] {
                    assert!(ratio(text, background) >= 4.5);
                }
            }
            assert!(ratio(theme.accent, theme.on_accent) >= 4.5);
            assert!(ratio(theme.on_selected, theme.selected) >= 4.5);
            assert!(ratio(theme.accent, theme.selected) >= 4.5);
        }
        for (color, _) in COLORS {
            assert!(ratio(color, contrast(color)) >= 4.5);
        }
        for color in [0xffcc0000, 0xffffea00, 0xff808080, 0xff757575, 0xff005aff] {
            assert!(ratio(color, contrast(color)) >= 4.5);
        }
    }
}
