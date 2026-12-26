use crate::{prelude::*, runtime};

#[test]
fn unchanged_screen_replaces_the_message_without_rendering() {
    let mut app = runtime(
        |state: &mut u32, msg| *state = msg,
        |state| button("Next", state + 1),
    );
    app.start();
    for _ in 0..2 {
        assert_eq!(app.event(1, 0, 10., 20.), 0);
        assert_eq!(app.event(1, 2, 10., 20.), 0);
        assert!(app.output().is_empty());
    }
    app.save();
    assert_eq!(app.state(), b"2");
}

#[test]
fn updates_multiple_labels_in_one_batch_using_unicode_scalars() {
    let old = row::<()>([text("a"), col([text("b"), text("c")])]);
    let next = row::<()>([text("日🦀"), col([text("b"), text("")])]);
    let mut output = Vec::new();
    next.encode(Some(&old), &mut output);
    assert_eq!(
        output,
        [
            2.,
            2.,
            2.,
            '日' as u32 as f64,
            '🦀' as u32 as f64,
            2.,
            5.,
            0.
        ]
    );
}

#[test]
fn structural_changes_replace_pending_text_patches() {
    let old = col([text("a"), button("b", ())]);
    for next in [
        col([text("c"), button("d", ())]),
        col([text("c"), button("b", ()).padding(4.)]),
        col([text("c"), text("b")]),
        row([text("c"), button("b", ())]),
        col([text("c")]),
    ] {
        let mut output = Vec::new();
        next.encode(Some(&old), &mut output);
        let mut full = Vec::new();
        next.encode(None, &mut full);
        assert_eq!(full[0], 1.);
        assert_eq!(output, full);
    }
}

#[test]
fn incompatible_snapshot_uses_initial_state() {
    let mut app = runtime(|state: &mut u32, ()| *state += 1, |s| text(*s));
    app.start();
    let initial = app.output().to_vec();
    app.input(2).copy_from_slice(b"{}");
    app.restore(2);
    assert_eq!(app.output(), initial);
    app.input(2).copy_from_slice(b"10");
    app.restore(1);
    assert_eq!(app.output(), initial);
}
