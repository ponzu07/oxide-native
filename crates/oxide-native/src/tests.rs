use crate::{prelude::*, runtime};

#[test]
fn unchanged_screen_replaces_the_message_without_rendering() {
    let mut app = runtime::<_, _, ()>(
        |state: &mut u32, msg| *state = msg,
        |state| button("Next", state + 1),
        None,
    );
    app.start();
    for _ in 0..2 {
        assert_eq!(app.event(1, 0, 10., 20.), 0);
        assert_eq!(app.event(1, 2, 10., 20.), 0);
        assert!(app.output().is_empty());
    }
    app.save();
    assert_eq!(app.state(), b"2");
    assert_eq!(app.store(), 0);
    assert!(app.state().is_empty());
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
fn incompatible_snapshot_reports_failure() {
    let mut app = runtime::<_, _, ()>(|state: &mut u32, ()| *state += 1, |s| text(*s), None);
    app.start();
    app.input(2).copy_from_slice(b"{}");
    assert_eq!(app.restore(2), 0);
    assert!(app.output().is_empty());
    app.input(2).copy_from_slice(b"10");
    assert_eq!(app.restore(1), 0);
    assert!(app.output().is_empty());
}

#[test]
fn scroll_and_input_include_styles_only_when_requested() {
    let view = scroll([
        input("a", "b", |s| s)
            .align_start()
            .color(0xffff_ffff)
            .background(0)
            .radius(8.)
            .strike()
            .bold(),
        text("c"),
    ])
    .scroll_key(7)
    .grow()
    .stretch();
    let mut output = Vec::new();
    view.encode(None, &mut output);
    #[rustfmt::skip]
    let expected = [
        1.,
        16., 1., 0., 0., 16., 1., 2., -1., -1., -1., 0., 0., 7., 2.,
        15., 2., 0., 0., 16., 0., 1., 4294967295., 0., 8., 1., 1., 1., 97., 1., 98.,
        3., 3., 0., 0., 16., 1., 99.,
    ];
    assert_eq!(output, expected);
}

#[test]
fn identifiers_preserve_the_value_and_separate_the_label_from_the_hint() {
    let mut view = identifier_input("00A", "会🦀", "例", |s| s).bold();
    let mut output = Vec::new();
    view.encode(None, &mut output);
    #[rustfmt::skip]
    let expected = [
        1., 17., 1., 0., 0., 16., 0., 0., -1., -1., -1., 0., 1.,
        3., 48., 48., 65., 1., '例' as u32 as f64, 2., '会' as u32 as f64, '🦀' as u32 as f64,
    ];
    assert_eq!(output, expected);
    for value in ["0", "000314159", "BK-000159", "０９ あ", ""] {
        assert_eq!(view.change(1, value).as_deref(), Some(value));
        let next = identifier_input(value, "会🦀", "例", |s| s).bold();
        next.encode(Some(&view), &mut output);
        assert!(output.is_empty());
    }
}

#[test]
fn changing_the_input_kind_label_or_hint_rebuilds_the_field() {
    let old = identifier_input("01", "ID", "例", |s| s);
    let mut output = Vec::new();
    for next in [
        input("01", "例", |s| s),
        identifier_input("01", "SKU", "例", |s| s),
        identifier_input("01", "ID", "見本", |s| s),
    ] {
        next.encode(Some(&old), &mut output);
        assert_eq!(output[0], 1.);
        old.encode(Some(&next), &mut output);
        assert_eq!(&output[..2], &[1., 7.]);
    }
    identifier_input("02", "ID", "例", |s| s).encode(Some(&old), &mut output);
    assert_eq!(output, [3., 1., 2., 48., 50.]);
}

#[test]
fn native_edits_are_not_echoed_but_a_reset_clears_the_field() {
    let mut app = runtime::<String, String, ()>(
        |value, msg| *value = msg,
        |value| {
            col([
                input(value, "", |s| s),
                text(value),
                button("Clear", String::new()),
            ])
        },
        None,
    );
    app.start();
    let value = "日🦀";
    let len = value.len() as u32;
    app.input(len).copy_from_slice(value.as_bytes());
    assert_eq!(app.change(2, len), 5);
    assert_eq!(
        app.output(),
        [2., 3., 2., '日' as u32 as f64, '🦀' as u32 as f64]
    );
    app.event(4, 0, 0., 0.);
    app.event(4, 2, 0., 0.);
    assert_eq!(app.output(), [3., 2., 0., 2., 3., 0.]);
}

#[test]
fn rejected_input_restores_the_previous_value() {
    let mut app = runtime::<String, String, ()>(|_, _| {}, |value| input(value, "", |s| s), None);
    app.start();
    app.input(1)[0] = b'a';
    assert_eq!(app.change(0, 1), 0);
    assert_eq!(app.change(1, 2), 0);
    assert_eq!(app.change(1, 1), 3);
    assert_eq!(app.output(), [3., 1., 0.]);
    app.input(1)[0] = 0xff;
    assert_eq!(app.change(1, 1), 0);
    assert!(app.output().is_empty());
}

#[test]
fn only_hot_reload_preserves_the_draft() {
    type State = (Vec<u32>, String);
    let mut app = runtime::<State, String, Vec<u32>>(
        |state, msg| state.1 = msg,
        |s| input(&s.1, "", |s| s),
        Some((|s| &s.0, |items| (items, String::new()))),
    );
    app.input(3).copy_from_slice(b"[1]");
    assert_ne!(app.load(3), 0);
    let initial = app.output().to_vec();
    app.input(5).copy_from_slice(b"draft");
    app.change(1, 5);
    let snapshot = app.save();
    assert_eq!(app.state(), br#"[[1],"draft"]"#);
    app.restore(snapshot);
    assert_ne!(app.output(), initial);

    let stored = app.store();
    assert_eq!(app.state(), b"[1]");
    app.load(stored);
    assert_eq!(app.output(), initial);
    app.input(2).copy_from_slice(b"{}");
    assert_eq!(app.load(2), 0);
    assert!(app.output().is_empty());
    app.store();
    assert_eq!(app.state(), b"[1]");
}

#[test]
fn shorter_snapshots_never_include_old_or_partial_json() {
    type State = std::collections::BTreeMap<(i32, i32), i32>;
    let mut app = runtime::<State, (), State>(
        |state, ()| {
            state.insert((1, 2), 3);
        },
        |_| button("Insert", ()),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.input(1024).fill(b'x');
    assert_eq!(app.store(), 2);
    assert_eq!(app.state(), b"{}");
    app.event(1, 0, 0., 0.);
    app.event(1, 2, 0., 0.);
    // タプルはJSONオブジェクトのキーにできない。
    assert_eq!(app.save(), 0);
    assert!(app.state().is_empty());
    assert_eq!(app.store(), 0);
    assert!(app.state().is_empty());
    app.start();
    assert_eq!(app.save(), 2);
    assert_eq!(app.state(), b"{}");
}
