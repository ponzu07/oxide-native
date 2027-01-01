use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

const BATCH_SIZE: usize = 20;
const PAGE_SIZE: usize = 100;

#[derive(Serialize, Deserialize)]
struct Task {
    title: String,
    done: bool,
}

#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
enum Filter {
    #[default]
    All,
    Open,
    Done,
}

impl Filter {
    fn includes(self, task: &Task) -> bool {
        match self {
            Self::All => true,
            Self::Open => !task.done,
            Self::Done => task.done,
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    tasks: Vec<Task>,
    filter: Filter,
    list_key: u32,
    #[serde(default)]
    visible: usize,
    #[serde(default)]
    page: usize,
    draft: String,
    pending: String,
    editing: Option<usize>,
    invalid: bool,
    deleted: Option<(usize, Task)>,
}

#[derive(Clone)]
enum Msg {
    Type(String),
    Submit,
    Edit(usize),
    Cancel,
    Toggle(usize),
    Delete(usize),
    Undo,
    Show(Filter),
    More,
    Page(usize),
}

impl State {
    fn show_page(&mut self, page: usize) {
        self.page = page;
        self.list_key = self.list_key.wrapping_add(1);
        self.visible = 0;
    }

    fn keep_page_in_range(&mut self) {
        if self.page == 0 {
            return;
        }
        let count = self
            .tasks
            .iter()
            .filter(|t| self.filter.includes(t))
            .count();
        let last = count.saturating_sub(1) / PAGE_SIZE;
        if self.page > last {
            self.show_page(last);
        }
    }

    fn finish_editing(&mut self) {
        self.editing = None;
        self.draft = std::mem::take(&mut self.pending);
        self.invalid = false;
    }
}

fn update(s: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Type(value) => {
            s.draft = value;
            if !s.invalid {
                return Update::Draft;
            }
            s.invalid = false;
            Update::ViewOnly
        }
        Msg::Submit => {
            let title = s.draft.trim().to_owned();
            if title.is_empty() {
                s.invalid = true;
                return Update::ViewOnly;
            }
            if let Some(i) = s.editing {
                s.tasks[i].title = title;
            } else {
                s.tasks.insert(0, Task { title, done: false });
                s.show_page(0);
                if s.filter == Filter::Done {
                    s.filter = Filter::All;
                }
            }
            s.deleted = None;
            s.finish_editing();
            Update::Render
        }
        Msg::Edit(i) => {
            if s.editing.is_none() {
                s.editing = Some(i);
                s.pending = std::mem::take(&mut s.draft);
                s.draft.clone_from(&s.tasks[i].title);
                s.invalid = false;
            }
            Update::ViewOnly
        }
        Msg::Cancel => {
            s.finish_editing();
            Update::ViewOnly
        }
        Msg::Toggle(i) => {
            s.tasks[i].done = !s.tasks[i].done;
            s.keep_page_in_range();
            Update::Render
        }
        Msg::Delete(i) => {
            s.deleted = Some((i, s.tasks.remove(i)));
            match s.editing {
                Some(index) if index == i => s.finish_editing(),
                Some(index) if index > i => s.editing = Some(index - 1),
                _ => {}
            }
            s.keep_page_in_range();
            Update::Render
        }
        Msg::Undo => {
            if let Some((i, task)) = s.deleted.take() {
                if let Some(index) = s.editing.as_mut().filter(|index| **index >= i) {
                    *index += 1;
                }
                if s.filter.includes(&task) {
                    let position = s.tasks[..i].iter().filter(|t| s.filter.includes(t)).count();
                    if position / PAGE_SIZE != s.page {
                        s.show_page(position / PAGE_SIZE);
                    }
                    s.visible = s.visible.max(position % PAGE_SIZE + 1);
                }
                s.tasks.insert(i, task);
            }
            Update::Render
        }
        Msg::Show(filter) => {
            if s.filter != filter {
                s.filter = filter;
                s.show_page(0);
            }
            Update::ViewOnly
        }
        Msg::More => {
            s.visible = (s.visible.clamp(BATCH_SIZE, PAGE_SIZE) + BATCH_SIZE).min(PAGE_SIZE);
            Update::ViewOnly
        }
        Msg::Page(page) => {
            s.show_page(page);
            Update::ViewOnly
        }
    }
}

fn persist(s: &State) -> &Vec<Task> {
    &s.tasks
}

fn restore(tasks: Vec<Task>) -> State {
    State {
        tasks,
        ..State::default()
    }
}

struct Palette {
    ink: u32,
    muted: u32,
    accent: u32,
    mint: u32,
    paper: u32,
    pale: u32,
    red: u32,
}

const LIGHT: Palette = Palette {
    ink: 0xff172d34,
    muted: 0xff51656c,
    accent: 0xff006b59,
    mint: 0xffd9f4e9,
    paper: 0xffffffff,
    pale: 0xfff2f6f6,
    red: 0xffaa3631,
};

const DARK: Palette = Palette {
    ink: 0xffe6f5f2,
    muted: 0xffadc7c3,
    accent: 0xff79e1c5,
    mint: 0xff143e38,
    paper: 0xff192d2d,
    pale: 0xff102120,
    red: 0xffffafa9,
};

impl Palette {
    fn action(&self, label: &str, msg: Msg, color: u32) -> View<Msg> {
        button(label, msg)
            .size(14.0)
            .color(color)
            .background(self.paper)
            .radius(12.0)
    }

    fn task_row(
        &self,
        index: usize,
        task: &Task,
        editing: Option<usize>,
        stacked: bool,
    ) -> View<Msg> {
        let mut title = text(&task.title)
            .grow()
            .align_start()
            .size(16.0)
            .color(self.ink);
        if task.done {
            title = title.color(self.muted).strike();
        }
        let mut cells = vec![
            button(if task.done { "✓" } else { "○" }, Msg::Toggle(index))
                .accessibility_label(format!("{}を完了", task.title))
                .checked(task.done)
                .size(24.0)
                .color(self.accent)
                .background(self.paper)
                .radius(16.0),
            title,
        ];
        let mut actions = Vec::new();
        if editing == Some(index) {
            actions.push(text("編集中").size(14.0).color(self.accent));
        } else if editing.is_none() {
            actions.push(
                self.action("編集", Msg::Edit(index), self.accent)
                    .accessibility_label(format!("{}を編集", task.title)),
            );
        }
        actions.push(
            self.action("削除", Msg::Delete(index), self.red)
                .accessibility_label(format!("{}を削除", task.title)),
        );
        let card = if stacked {
            col([
                row(cells).gap(8.0),
                row(actions.into_iter().map(View::grow)).gap(12.0),
            ])
            .stretch()
        } else {
            cells.extend(actions);
            row(cells)
        };
        card.gap(if stacked { 4.0 } else { 8.0 })
            .padding(6.0)
            .background(self.paper)
            .radius(16.0)
    }

    fn tabs(&self, filter: Filter) -> View<Msg> {
        row([
            (Filter::All, "すべて"),
            (Filter::Open, "未完了"),
            (Filter::Done, "完了"),
        ]
        .map(|(value, label)| {
            let tab = button(label, Msg::Show(value))
                .selected(filter == value)
                .grow()
                .radius(12.0)
                .size(14.0);
            if filter == value {
                tab.bold().color(self.accent).background(self.mint)
            } else {
                tab.color(self.muted).background(self.pale)
            }
        }))
        .gap(4.0)
    }

    fn screen(&self, s: &State, window: Window) -> View<Msg> {
        let stacked = window.width > 0.0
            && (window.width < 360.0 || (window.width < 480.0 && window.font_scale >= 1.5));
        let height = window.height - window.keyboard_height;
        let compact = window.height > 0.0
            && (height < 480.0 || (stacked && window.font_scale >= 1.5 && height < 600.0));
        let short = window.height > 0.0 && height < 360.0;
        let open = s.tasks.iter().filter(|task| !task.done).count();
        let editing = s.editing.is_some();
        let stack_editor = stacked && (!compact || (editing && !short));
        let hide_heading = short || (compact && stack_editor);
        let field = input(
            &s.draft,
            if editing {
                "タスク名を編集"
            } else {
                "新しいタスク"
            },
            Msg::Type,
        )
        .on_submit(Msg::Submit)
        .auto_focus(editing)
        .disable_fullscreen_input()
        .grow()
        .padding(12.0)
        .background(self.paper)
        .radius(14.0)
        .color(self.ink);
        let mut actions = vec![
            button(if editing { "保存" } else { "追加" }, Msg::Submit)
                .padding(if stacked || compact { 10.0 } else { 14.0 })
                .bold()
                .color(self.paper)
                .background(self.accent)
                .radius(14.0),
        ];
        if editing {
            actions.push(self.action("取消", Msg::Cancel, self.muted));
        }
        let total = match s.filter {
            Filter::All => s.tasks.len(),
            Filter::Open => open,
            Filter::Done => s.tasks.len() - open,
        };
        let pages = total.div_ceil(PAGE_SIZE);
        let current = s.page.min(pages.saturating_sub(1));
        let mut filtered = s
            .tasks
            .iter()
            .enumerate()
            .filter(|(_, task)| s.filter.includes(task))
            .skip(current * PAGE_SIZE)
            .take(PAGE_SIZE);
        let mut rows: Vec<_> = filtered
            .by_ref()
            .take(s.visible.max(BATCH_SIZE))
            .map(|(index, task)| self.task_row(index, task, s.editing, stacked))
            .collect();
        let more = filtered.next().is_some();
        if more {
            rows.push(self.action("さらに表示", Msg::More, self.accent));
        }
        if rows.is_empty() {
            let message = match s.filter {
                Filter::All => "タスクはまだありません",
                Filter::Open => "未完了のタスクはありません",
                Filter::Done => "完了したタスクはありません",
            };
            let label = text(message).size(15.0).color(self.muted);
            rows.push(if compact {
                label
            } else {
                col([image("empty", 144, 96), label])
                    .gap(12.0)
                    .padding(16.0)
            });
        }
        let title = text("マイタスク")
            .heading()
            .bold()
            .color(self.ink)
            .align_start();
        let count = text(format!("残り {open} 件"))
            .bold()
            .size(14.0)
            .color(self.accent);
        let mut page = Vec::new();
        if !hide_heading {
            page.push(if compact {
                row([title.size(20.0).grow().max_lines(1), count])
            } else if stacked {
                col([title.size(24.0), count.align_start()]).stretch()
            } else {
                row([title.size(28.0).grow(), count])
            });
        }
        // 見出しが消えても、入力中の行を同じ位置で追跡する。
        if stack_editor {
            page.push(row([field]).key(1));
            page.push(row(actions.into_iter().map(View::grow)).gap(8.0));
        } else {
            page.push(row(std::iter::once(field).chain(actions)).gap(8.0).key(1));
        }
        if s.invalid {
            page.push(
                text("タスク名を入力してください")
                    .align_start()
                    .size(14.0)
                    .color(self.red),
            );
        }
        let mut controls = vec![self.tabs(s.filter)];
        if pages > 1 {
            controls.push(
                row([
                    self.action("前へ", Msg::Page(current.saturating_sub(1)), self.accent)
                        .accessibility_label("前のページ")
                        .disabled(current == 0)
                        .grow(),
                    text(format!("{} / {pages}", current + 1))
                        .color(self.ink)
                        .size(14.0)
                        .grow(),
                    self.action("次へ", Msg::Page(current + 1), self.accent)
                        .accessibility_label("次のページ")
                        .disabled(current + 1 == pages)
                        .grow(),
                ])
                .gap(8.0),
            );
        }
        if short {
            // キーボード表示中も一覧と絞り込みを一緒にスクロールできる。
            rows.splice(..0, controls);
        } else {
            page.extend(controls);
        }
        let mut list = scroll(rows)
            .scroll_key(s.list_key)
            .stretch()
            .grow()
            .gap(8.0);
        if more {
            list = list.on_end_reached(Msg::More);
        }
        page.push(list);
        if s.deleted.is_some() {
            page.push(
                row([
                    text("削除しました").align_start().grow().color(self.paper),
                    self.action("元に戻す", Msg::Undo, self.accent)
                        .padding(10.0),
                ])
                .background(self.ink)
                .padding(10.0)
                .radius(16.0),
            );
        }
        let (gap, padding) = if compact {
            (6.0, 8.0)
        } else if stacked {
            (8.0, 12.0)
        } else {
            (12.0, 20.0)
        };
        let screen = col(page)
            .stretch()
            .grow()
            .gap(gap)
            .padding(padding)
            .background(self.pale);
        if editing {
            screen.on_back(Msg::Cancel)
        } else if s.filter != Filter::All {
            screen.on_back(Msg::Show(Filter::All))
        } else {
            screen
        }
    }
}

fn view(s: &State, window: Window) -> View<Msg> {
    let palette = match window.color_scheme {
        ColorScheme::Light => LIGHT,
        ColorScheme::Dark => DARK,
    };
    palette.screen(s, window)
}

oxide_native::app!(State, update, responsive = view, persist, restore);

#[cfg(test)]
mod tests;
