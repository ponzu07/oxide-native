use oxide_native::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct Task {
    title: String,
    done: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct State {
    tasks: Vec<Task>,
    draft: String,
    editing: Option<(usize, String)>,
    removed: Option<(usize, Task)>,
}

impl State {
    fn entry(&self) -> &str {
        self.editing
            .as_ref()
            .map_or(&self.draft, |(_, title)| title)
    }
}

#[derive(Clone)]
enum Msg {
    Type(String),
    Submit,
    Toggle(usize),
    Edit(usize),
    Cancel,
    Delete,
    Undo,
}

fn update(state: &mut State, msg: Msg) -> Update {
    match msg {
        Msg::Type(value) => {
            let empty = state.entry().trim().is_empty();
            if let Some((_, title)) = &mut state.editing {
                *title = value;
            } else {
                state.draft = value;
            }
            if empty == state.entry().trim().is_empty() {
                return Update::Draft;
            }
        }
        Msg::Submit => {
            let title = state.entry().trim().to_owned();
            if !title.is_empty() {
                if let Some((i, _)) = state.editing.take() {
                    state.tasks[i].title = title;
                } else {
                    state.tasks.insert(0, Task { title, done: false });
                    state.draft.clear();
                }
                state.removed = None;
                return Update::Render;
            }
        }
        Msg::Toggle(i) => {
            state.tasks[i].done = !state.tasks[i].done;
            return Update::Render;
        }
        Msg::Edit(i) => state.editing = Some((i, state.tasks[i].title.clone())),
        Msg::Cancel => state.editing = None,
        Msg::Delete => {
            if let Some((i, _)) = state.editing.take() {
                state.removed = Some((i, state.tasks.remove(i)));
                return Update::Render;
            }
        }
        Msg::Undo => {
            if state.editing.is_some() {
                return Update::ViewOnly;
            }
            if let Some((i, task)) = state.removed.take() {
                state.tasks.insert(i, task);
                return Update::Render;
            }
        }
    }
    Update::ViewOnly
}

const TEAL: u32 = 0xff10645b;
const INK: u32 = 0xff183433;

fn view(state: &State, window: Window) -> View<Msg> {
    let editing = state.editing.is_some();
    let field = input(
        state.entry(),
        if editing { "Edit task" } else { "New task" },
        Msg::Type,
    )
    .auto_focus(editing)
    .disable_fullscreen_input()
    .on_submit(Msg::Submit)
    .color(INK)
    .background(0xffedf5f4)
    .padding(12.)
    .radius(12.)
    .grow();
    let submit = button(if editing { "Save" } else { "Add" }, Msg::Submit)
        .disabled(state.entry().trim().is_empty())
        .background(TEAL)
        .padding(12.);
    let mut page = Vec::new();
    // 横向きのキーボードや大きな文字で狭くなったら、入力欄とタスクを優先する。
    let short = window.height > 0. && window.height - window.keyboard_height < 320.;
    let wide = window.width >= 280. * window.font_scale;
    if window.height == 0. || (!short && wide) {
        let title = text(if editing { "Edit task" } else { "Tasks" })
            .heading()
            .size(30.)
            .bold()
            .align_start()
            .color(INK)
            .grow();
        let mut heading = vec![title];
        if !editing && !state.tasks.is_empty() {
            let done = state.tasks.iter().filter(|task| task.done).count();
            heading.push(
                text(format!("{done} of {} done", state.tasks.len()))
                    .size(15.)
                    .bold()
                    .color(TEAL),
            );
        }
        page.push(row(heading).key(0).gap(8.));
    }
    if editing {
        let cancel = button("Cancel", Msg::Cancel).background(TEAL).padding(12.);
        let delete = button("Delete", Msg::Delete)
            .background(0xff983645)
            .padding(12.);
        if short && wide && window.width >= 480. {
            page.push(row([field, submit, cancel, delete]).gap(8.));
        } else {
            page.push(row([field, submit]).gap(8.));
            page.push(row([cancel.grow(), delete.grow()]).gap(8.));
        }
        return scroll(page)
            .stretch()
            .gap(12.)
            .padding(if short { 10. } else { 16. })
            .on_back(Msg::Cancel);
    }
    page.push(row([field, submit]).gap(8.));
    let mut list = Vec::new();
    if let Some((_, task)) = &state.removed {
        list.push(
            button("Undo delete", Msg::Undo)
                .accessibility_label(format!("Restore {}", task.title))
                .background(TEAL),
        );
    }
    for (i, task) in state.tasks.iter().enumerate() {
        let toggle = button(if task.done { "✓" } else { "○" }, Msg::Toggle(i))
            .accessibility_label(format!("Complete {}", task.title))
            .checked(task.done)
            .size(22.)
            .background(TEAL);
        let title = text(&task.title)
            .align_start()
            .grow()
            .max_lines(3)
            .color(if task.done { 0xff526866 } else { INK });
        let edit = button("Edit", Msg::Edit(i))
            .accessibility_label(format!("Edit {}", task.title))
            .background(TEAL)
            .padding(10.);
        list.push(row([toggle, if task.done { title.strike() } else { title }, edit]).gap(8.));
    }
    if list.is_empty() {
        list.push(
            col([
                text("No tasks yet").size(20.).bold().color(INK),
                text("Add your first task above.").size(16.).color(TEAL),
            ])
            .gap(6.)
            .padding(28.)
            .radius(18.)
            .background(0xfff1f7f6),
        );
    }
    page.push(scroll(list).stretch().gap(12.).grow());
    col(page).stretch().gap(16.).padding(16.).grow()
}

fn persist(state: &State) -> &Vec<Task> {
    &state.tasks
}

fn restore(tasks: Vec<Task>) -> State {
    State {
        tasks,
        ..State::default()
    }
}

oxide_native::app!(State, update, responsive = view, persist, restore);

#[test]
fn editing_keeps_the_new_task_draft_separate() {
    let mut state = State::default();
    update(&mut state, Msg::Type("   ".into()));
    update(&mut state, Msg::Submit);
    assert!(state.tasks.is_empty());
    update(&mut state, Msg::Type(" Read ".into()));
    update(&mut state, Msg::Submit);
    update(&mut state, Msg::Type("Cook".into()));
    update(&mut state, Msg::Edit(0));
    update(&mut state, Msg::Type("Run".into()));
    assert_eq!(persist(&state)[0].title, "Read");
    update(&mut state, Msg::Cancel);
    assert_eq!(state.entry(), "Cook");
    update(&mut state, Msg::Edit(0));
    update(&mut state, Msg::Type("Walk".into()));
    update(&mut state, Msg::Submit);
    assert_eq!(state.entry(), "Cook");
    assert_eq!(persist(&state)[0].title, "Walk");
}

#[test]
fn undo_restores_the_position_and_completion() {
    let mut state = State::default();
    for name in ["Read", "Run"] {
        update(&mut state, Msg::Type(name.into()));
        update(&mut state, Msg::Submit);
    }
    update(&mut state, Msg::Toggle(1));
    update(&mut state, Msg::Edit(1));
    update(&mut state, Msg::Delete);
    assert_eq!(persist(&state).len(), 1);
    update(&mut state, Msg::Undo);
    let reopened = restore(state.tasks);
    assert_eq!(reopened.tasks[1].title, "Read");
    assert!(reopened.tasks[1].done);
    assert!(reopened.entry().is_empty());
}
