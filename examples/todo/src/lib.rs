use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

const PAGE_SIZE: usize = 20;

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
}

impl State {
    fn show_from_top(&mut self) {
        self.list_key = self.list_key.wrapping_add(1);
        self.visible = 0;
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
                s.show_from_top();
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
            Update::Render
        }
        Msg::Delete(i) => {
            s.deleted = Some((i, s.tasks.remove(i)));
            match s.editing {
                Some(index) if index == i => s.finish_editing(),
                Some(index) if index > i => s.editing = Some(index - 1),
                _ => {}
            }
            Update::Render
        }
        Msg::Undo => {
            if let Some((i, task)) = s.deleted.take() {
                if let Some(index) = s.editing.as_mut().filter(|index| **index >= i) {
                    *index += 1;
                }
                s.tasks.insert(i, task);
            }
            Update::Render
        }
        Msg::Show(filter) => {
            if s.filter != filter {
                s.filter = filter;
                s.show_from_top();
            }
            Update::ViewOnly
        }
        Msg::More => {
            s.visible = s.visible.max(PAGE_SIZE).saturating_add(PAGE_SIZE);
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

const INK: u32 = 0xff172d34;
const MUTED: u32 = 0xff51656c;
const ACCENT: u32 = 0xff006b59;
const MINT: u32 = 0xffd9f4e9;
const PAPER: u32 = 0xffffffff;
const PALE: u32 = 0xfff2f6f6;
const RED: u32 = 0xffaa3631;

fn action(label: &str, msg: Msg, color: u32) -> View<Msg> {
    button(label, msg)
        .size(14.0)
        .color(color)
        .background(PAPER)
        .radius(12.0)
}

fn task_row(index: usize, task: &Task, editing: Option<usize>) -> View<Msg> {
    let mut title = text(&task.title).grow().align_start().size(16.0).color(INK);
    if task.done {
        title = title.color(MUTED).strike();
    }
    let mut cells = vec![
        button(if task.done { "✓" } else { "○" }, Msg::Toggle(index))
            .accessibility_label(format!("{}を完了", task.title))
            .checked(task.done)
            .size(24.0)
            .color(ACCENT)
            .background(PAPER)
            .radius(16.0),
        title,
    ];
    if editing == Some(index) {
        cells.push(text("編集中").size(14.0).color(ACCENT));
    } else if editing.is_none() {
        cells.push(
            action("編集", Msg::Edit(index), ACCENT)
                .accessibility_label(format!("{}を編集", task.title)),
        );
    }
    cells.push(
        action("削除", Msg::Delete(index), RED)
            .accessibility_label(format!("{}を削除", task.title)),
    );
    row(cells)
        .gap(4.0)
        .padding(6.0)
        .background(PAPER)
        .radius(16.0)
}

fn tabs(filter: Filter) -> View<Msg> {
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
            tab.bold().color(ACCENT).background(MINT)
        } else {
            tab.color(MUTED).background(PALE)
        }
    }))
    .gap(4.0)
}

fn view(s: &State) -> View<Msg> {
    let open = s.tasks.iter().filter(|task| !task.done).count();
    let editing = s.editing.is_some();
    let mut editor = vec![
        input(
            &s.draft,
            if editing {
                "タスク名を編集"
            } else {
                "新しいタスク"
            },
            Msg::Type,
        )
        .on_submit(Msg::Submit)
        .grow()
        .padding(12.0)
        .background(PAPER)
        .radius(14.0)
        .color(INK),
        button(if editing { "保存" } else { "追加" }, Msg::Submit)
            .padding(14.0)
            .bold()
            .color(PAPER)
            .background(ACCENT)
            .radius(14.0),
    ];
    if editing {
        editor.push(action("取消", Msg::Cancel, MUTED));
    }
    let mut filtered = s
        .tasks
        .iter()
        .enumerate()
        .filter(|(_, task)| s.filter.includes(task));
    let mut rows: Vec<_> = filtered
        .by_ref()
        .take(s.visible.max(PAGE_SIZE))
        .map(|(index, task)| task_row(index, task, s.editing))
        .collect();
    let more = filtered.next().is_some();
    if more {
        rows.push(action("さらに表示", Msg::More, ACCENT));
    }
    if rows.is_empty() {
        let message = match s.filter {
            Filter::All => "タスクはまだありません",
            Filter::Open => "未完了のタスクはありません",
            Filter::Done => "完了したタスクはありません",
        };
        rows.push(text(message).size(15.0).padding(24.0).color(MUTED));
    }
    let mut page = vec![
        row([
            text("マイタスク")
                .bold()
                .size(28.0)
                .color(INK)
                .grow()
                .align_start(),
            text(format!("残り {open} 件"))
                .bold()
                .size(14.0)
                .color(ACCENT),
        ]),
        row(editor).gap(8.0),
    ];
    if s.invalid {
        page.push(
            text("タスク名を入力してください")
                .align_start()
                .size(14.0)
                .color(RED),
        );
    }
    page.push(tabs(s.filter));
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
                text("削除しました").align_start().grow().color(PAPER),
                action("元に戻す", Msg::Undo, ACCENT).padding(10.0),
            ])
            .background(INK)
            .padding(10.0)
            .radius(16.0),
        );
    }
    col(page)
        .stretch()
        .grow()
        .gap(12.0)
        .padding(20.0)
        .background(PALE)
}

oxide_native::app!(State, update, view, persist, restore);

#[cfg(test)]
mod tests;
