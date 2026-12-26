use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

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
}

fn update(s: &mut State, msg: Msg) {
    match msg {
        Msg::Type(value) => {
            s.draft = value;
            s.invalid = false;
        }
        Msg::Submit => {
            let title = s.draft.trim().to_owned();
            if title.is_empty() {
                s.invalid = true;
                return;
            }
            if let Some(i) = s.editing {
                s.tasks[i].title = title;
            } else {
                s.tasks.insert(0, Task { title, done: false });
                s.list_key = s.list_key.wrapping_add(1);
                if s.filter == Filter::Done {
                    s.filter = Filter::All;
                }
            }
            s.deleted = None;
            update(s, Msg::Cancel);
        }
        Msg::Edit(i) => {
            if s.editing.is_some() {
                return;
            }
            s.editing = Some(i);
            s.pending = std::mem::take(&mut s.draft);
            s.draft.clone_from(&s.tasks[i].title);
            s.invalid = false;
        }
        Msg::Cancel => {
            s.editing = None;
            s.draft = std::mem::take(&mut s.pending);
            s.invalid = false;
        }
        Msg::Toggle(i) => s.tasks[i].done = !s.tasks[i].done,
        Msg::Delete(i) => {
            s.deleted = Some((i, s.tasks.remove(i)));
            match s.editing {
                Some(index) if index == i => update(s, Msg::Cancel),
                Some(index) if index > i => s.editing = Some(index - 1),
                _ => {}
            }
        }
        Msg::Undo => {
            if let Some((i, task)) = s.deleted.take() {
                if let Some(index) = s.editing.as_mut().filter(|index| **index >= i) {
                    *index += 1;
                }
                s.tasks.insert(i, task);
            }
        }
        Msg::Show(filter) => {
            if s.filter != filter {
                s.filter = filter;
                s.list_key = s.list_key.wrapping_add(1);
            }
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
            .size(24.0)
            .color(ACCENT)
            .background(PAPER)
            .radius(16.0),
        title,
    ];
    if editing == Some(index) {
        cells.push(text("編集中").size(14.0).color(ACCENT));
    } else if editing.is_none() {
        cells.push(action("編集", Msg::Edit(index), ACCENT));
    }
    cells.push(action("削除", Msg::Delete(index), RED));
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
    let mut rows = Vec::new();
    for (index, task) in s.tasks.iter().enumerate() {
        if s.filter.includes(task) {
            rows.push(task_row(index, task, s.editing));
        }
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
    page.push(
        scroll(rows)
            .scroll_key(s.list_key)
            .stretch()
            .grow()
            .gap(8.0),
    );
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
