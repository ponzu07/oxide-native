use super::*;

fn add(s: &mut State, value: &str) {
    update(s, Msg::Type(value.into()));
    update(s, Msg::Submit);
}

#[test]
fn validates_titles_before_adding_or_editing() {
    let mut s = State::default();
    add(&mut s, " 　");
    assert!(s.invalid);
    assert!(s.tasks.is_empty());
    add(&mut s, "  買い物 🥛 ");
    assert!(!s.invalid);
    assert_eq!(s.tasks[0].title, "買い物 🥛");
    assert!(s.draft.is_empty());

    update(&mut s, Msg::Toggle(0));
    update(&mut s, Msg::Edit(0));
    assert_eq!(s.draft, "買い物 🥛");
    add(&mut s, " ");
    assert!(s.invalid);
    assert_eq!(s.editing, Some(0));
    assert_eq!(s.tasks[0].title, "買い物 🥛");
    add(&mut s, "牛乳");
    assert_eq!(s.tasks[0].title, "牛乳");
    assert!(s.tasks[0].done);
    assert_eq!(s.tasks.len(), 1);
}

#[test]
fn cancelling_and_deleting_the_edited_task_discard_the_draft() {
    let mut s = State::default();
    add(&mut s, "散歩");
    update(&mut s, Msg::Edit(0));
    update(&mut s, Msg::Type("運動".into()));
    update(&mut s, Msg::Cancel);
    assert_eq!(s.tasks[0].title, "散歩");
    update(&mut s, Msg::Edit(0));
    update(&mut s, Msg::Delete(0));
    assert_eq!(s.editing, None);
    assert!(s.draft.is_empty());
    update(&mut s, Msg::Undo);
    assert_eq!(s.tasks[0].title, "散歩");
}

#[test]
fn editing_preserves_the_unsubmitted_task() {
    let mut s = State::default();
    add(&mut s, "買い物");
    update(&mut s, Msg::Type("散歩".into()));
    update(&mut s, Msg::Edit(0));
    update(&mut s, Msg::Type("牛乳".into()));
    update(&mut s, Msg::Edit(0));
    assert_eq!(s.draft, "牛乳");
    update(&mut s, Msg::Cancel);
    assert_eq!(s.draft, "散歩");
    update(&mut s, Msg::Edit(0));
    add(&mut s, "パン");
    assert_eq!(s.draft, "散歩");
    assert_eq!(s.tasks[0].title, "パン");
}

#[test]
fn deleting_and_restoring_another_row_keeps_the_edit_target() {
    let mut s = State::default();
    for title in ["A", "B", "C"] {
        add(&mut s, title);
    }
    update(&mut s, Msg::Edit(1));
    update(&mut s, Msg::Delete(0));
    assert_eq!(s.editing, Some(0));
    update(&mut s, Msg::Undo);
    assert_eq!(s.editing, Some(1));
    add(&mut s, "B2");
    let titles: Vec<_> = s.tasks.iter().map(|t| t.title.as_str()).collect();
    assert_eq!(titles, ["C", "B2", "A"]);
}

#[test]
fn adding_from_completed_tasks_shows_the_new_task() {
    let mut s = State::default();
    add(&mut s, "done");
    update(&mut s, Msg::Toggle(0));
    update(&mut s, Msg::Show(Filter::Done));
    assert!(s.filter.includes(&s.tasks[0]));
    add(&mut s, "next");
    assert!(s.filter.includes(&s.tasks[0]));
    update(&mut s, Msg::Show(Filter::Open));
    assert!(s.filter.includes(&s.tasks[0]));
    assert!(!s.filter.includes(&s.tasks[1]));
}
