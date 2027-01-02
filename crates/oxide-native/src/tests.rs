use crate::{prelude::*, runtime};

#[test]
fn commands_require_a_listener_and_are_not_replayed() {
    let mut app = runtime(
        |_: &mut u32, ()| Update::ViewOnly.send("本📚\0"),
        |_| button("開く", ()).on_back(()),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.event(0, 8, 0.0, 0.0);
    assert_eq!(app.output(), [4.0]);
    assert_eq!(app.event(0, 12, 1.0, 0.0), 0);
    app.event(1, 0, 0.0, 0.0);
    assert_eq!(app.event(1, 2, 0.0, 0.0), 6);
    assert_eq!(
        app.output(),
        [12.0, 3.0, 0x672c as f64, 0x1f4da as f64, 0.0, 4.0]
    );
    let length = app.save();
    assert_eq!(app.state(), b"0");
    app.restore(length);
    assert_eq!(app.output()[0], 1.0);
    assert_eq!(app.event(0, 8, 0.0, 0.0), 6);
    app.event(0, 12, 0.0, 0.0);
    app.event(0, 8, 0.0, 0.0);
    assert_eq!(app.output(), [4.0]);
}

#[test]
fn commands_can_accompany_drafts_and_rendered_replies() {
    let mut app = runtime(
        |s: &mut String, value: String| -> Response {
            if value == "表示" {
                *s = "完了".into();
                return Update::Render.send("");
            }
            if value == "無効" {
                return Update::ViewOnly.into();
            }
            *s = value;
            Update::Draft.send(s.as_str())
        },
        |s| input(s, "入力", |s| s).on_message(|s| Some(s.into())),
        Some((|s| s, |s| s)),
    );
    app.event(0, 12, 1.0, 0.0);
    app.start();
    app.input(1)[0] = b'A';
    assert_eq!(app.change(1, 1), 4);
    assert_eq!(app.output(), [12.0, 1.0, 65.0, 4.0]);
    assert!(notify(app.as_mut(), "表示") > 2);
    assert_eq!(&app.output()[..2], [12.0, 0.0]);
    notify(app.as_mut(), "無効");
    assert_eq!(app.output(), [4.0]);
}

#[test]
fn existing_update_conversions_keep_working() {
    struct Status;
    impl From<Status> for Update {
        fn from(_: Status) -> Update {
            Update::ViewOnly
        }
    }
    let mut app = runtime(
        |_: &mut (), ()| Status,
        |_| text("前").on_back(()),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.event(0, 8, 0.0, 0.0);
    assert_eq!(app.output(), [4.0]);
}

fn notify(app: &mut dyn crate::Runtime, value: &str) -> u32 {
    let len = value.len() as u32;
    app.input(len).copy_from_slice(value.as_bytes());
    app.change(0, len)
}

#[test]
fn messages_use_the_current_root_and_the_latest_draft() {
    #[derive(Clone)]
    enum Action {
        Type(String),
        Save(String),
    }
    type State = (String, String);
    let mut app = runtime::<State, Action, String, _>(
        |s: &mut State, action| match action {
            Action::Type(text) => {
                s.0 = text;
                Update::Draft
            }
            Action::Save(text) => {
                s.1 = text;
                Update::Render
            }
        },
        |s| {
            let draft = s.0.clone();
            input(&s.0, "メモ", Action::Type)
                .on_message(move |value| (value == "保存").then(|| Action::Save(draft.clone())))
        },
        Some((|s| &s.1, |saved| (String::new(), saved))),
    );
    assert_eq!(notify(app.as_mut(), "保存"), 0);
    app.start();
    let draft = "明日📚";
    app.input(draft.len() as u32)
        .copy_from_slice(draft.as_bytes());
    app.change(1, draft.len() as u32);
    assert_eq!(app.output(), [4.0]);
    assert_eq!(notify(app.as_mut(), "保存"), 1);
    assert_eq!(app.output(), [8.0]);
    app.store();
    assert_eq!(app.state(), "\"明日📚\"".as_bytes());
}

#[test]
fn a_notification_cannot_redirect_a_press_to_another_record() {
    #[derive(Clone)]
    enum Msg {
        Show(u32),
        Delete(u32),
    }
    type State = (u32, Option<u32>, bool, bool);
    for (keyed, visible) in [(true, true), (true, false), (false, true), (false, false)] {
        let mut app = runtime::<State, _, (), _>(
            |s, msg| match msg {
                Msg::Show(id) => s.0 = id,
                Msg::Delete(id) => s.1 = Some(id),
            },
            |s| {
                let name = if s.3 {
                    s.0.to_string()
                } else {
                    "同じ店名".into()
                };
                let item = row([text(name), button("削除", Msg::Delete(s.0))]);
                let page = if s.2 { item.key(s.0) } else { item };
                page.on_message(|value| value.parse().ok().map(Msg::Show))
            },
            None,
        );
        let initial: State = (1, None, keyed, visible);
        let bytes = serde_json::to_vec(&initial).unwrap();
        app.input(bytes.len() as u32).copy_from_slice(&bytes);
        app.restore(bytes.len() as u32);
        app.event(3, 0, 0., 0.);
        notify(app.as_mut(), "2");
        app.event(3, 1, 2., 0.);
        notify(app.as_mut(), "3");
        app.event(3, 2, 2., 0.);
        app.save();
        let after: State = serde_json::from_slice(app.state()).unwrap();
        assert_eq!(after, (3, (!keyed).then_some(1), keyed, visible));

        app.event(3, 0, 0., 0.);
        app.event(3, 2, 0., 0.);
        app.save();
        let after: State = serde_json::from_slice(app.state()).unwrap();
        assert_eq!(after.1, Some(3));
    }
}

#[test]
fn a_press_keeps_the_target_and_reads_current_input_across_notifications() {
    #[derive(Clone)]
    enum Msg {
        Change(String),
        Next,
        Save(u32),
    }
    type State = (u32, String, String);
    let mut app = runtime::<State, _, String, _>(
        |s, msg| {
            match msg {
                Msg::Change(value) => {
                    s.1 = value;
                    return Update::Draft;
                }
                Msg::Next => s.0 += 1,
                Msg::Save(id) => s.2 = format!("{id}/{}", s.1),
            }
            Update::ViewOnly
        },
        |s| {
            col([
                input(&s.1, "名前", Msg::Change),
                button("保存", Msg::Save(s.0)),
            ])
            .on_message(|_| Some(Msg::Next))
        },
        Some((|s| &s.2, |saved| (0, String::new(), saved))),
    );
    app.start();
    app.event(3, 0, 0., 0.);
    for value in ["東", "東京"] {
        let len = value.len() as u32;
        app.input(len).copy_from_slice(value.as_bytes());
        app.change(2, len);
        if value == "東" {
            notify(app.as_mut(), "次へ");
        }
    }
    app.event(3, 2, 0., 0.);
    app.store();
    assert_eq!(app.state(), "\"0/東京\"".as_bytes());
}

#[test]
fn ignored_and_invisible_notifications_keep_the_pressed_button() {
    let mut app = runtime(
        |s: &mut u32, value| *s += value,
        |_| {
            col([button("加算", 1).on_message(|_| Some(99))])
                .on_message(|s| s.parse::<u32>().ok())
                .map(|value| value * 2)
        },
        Some((|s| s, |s| s)),
    );
    app.start();
    app.event(2, 0, 1.0, 1.0);
    assert_eq!(notify(app.as_mut(), "abc"), 0);
    app.input(1)[0] = 255;
    assert_eq!(app.change(0, 1), 0);
    assert_eq!(notify(app.as_mut(), "5"), 1);
    assert_eq!(app.output(), [8.0]);
    app.event(2, 2, 1.0, 1.0);
    app.store();
    assert_eq!(app.state(), b"12");
}

#[test]
fn a_message_can_change_the_screen_and_remove_its_own_receiver() {
    let mut app = runtime(
        |s: &mut String, value| {
            *s = value;
            Update::ViewOnly
        },
        |s| {
            if s.is_empty() {
                text("待機中").on_message(|s| Some(s.to_owned()))
            } else {
                text(s)
            }
        },
        Some((|s| s, |s| s)),
    );
    app.start();
    assert!(notify(app.as_mut(), "受信") > 1);
    assert_eq!(&app.output()[..3], &[4.0, 2.0, 1.0]);
    assert_eq!(notify(app.as_mut(), "再送"), 0);
    app.store();
    assert_eq!(app.state(), "\"受信\"".as_bytes());
}

#[test]
fn keyboard_changes_survive_rotation_without_overwriting_drafts() {
    let mut app = crate::responsive_runtime(
        |s: &mut String, value: String| {
            *s = value;
            Update::Draft
        },
        |s, window| input(s, "名前", |s| s).on_submit(format!("{s} {}", window.keyboard_height)),
        Some((|s| s, |s| s)),
    );
    app.event(0, 13, 222., 0.);
    app.start();
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(1, 3);
    for invalid in [-1., f64::NAN, f64::MAX, f64::INFINITY] {
        assert_eq!(app.event(0, 13, invalid, 0.), 0);
    }
    app.event(1250, 10, 710., 320.);
    app.event(1, 5, 0., 0.);
    app.store();
    assert_eq!(app.state(), "\"本 222\"".as_bytes());
    app.event(0, 13, 0., 0.);
    app.event(1, 5, 0., 0.);
    app.store();
    assert_eq!(app.state(), "\"本 222 0\"".as_bytes());
}

#[test]
fn window_changes_keep_drafts_and_never_serialize_the_window() {
    fn form(value: &String, window: Window) -> View<String> {
        let prompt = format!(
            "{:?} {}×{} {}",
            window.color_scheme, window.width, window.height, window.font_scale
        );
        input(value, &prompt, |s| s).on_submit(format!("{value} {prompt}"))
    }
    let mut app = crate::responsive_runtime::<String, _, _, _>(
        |value, text| {
            *value = text;
            Update::Draft
        },
        form,
        Some((|s| s, |s| s)),
    );
    assert_eq!(app.event(0, 9, 1., 1.), 3);
    assert_eq!(app.output(), &[9.0, 10.0, 13.0]);
    assert_eq!(app.event(1250, 10, 390.5, 825.), 0);
    app.input(3).copy_from_slice(br#""a""#);
    app.load(3);
    let window = Window {
        width: 390.5,
        height: 825.,
        keyboard_height: 0.,
        font_scale: 1.25,
        color_scheme: ColorScheme::Dark,
    };
    let mut expected = Vec::new();
    form(&"a".to_owned(), window).encode(None, &mut expected);
    assert_eq!(app.output(), expected);
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(1, 3);
    assert_eq!(app.event(1250, 10, 390.5, 825.), 0);
    app.event(2000, 10, 320., 550.);
    form(
        &"本".to_owned(),
        Window {
            width: 320.,
            height: 550.,
            font_scale: 2.,
            ..window
        },
    )
    .encode(None, &mut expected);
    assert_eq!(app.output(), expected);
    app.event(0, 9, 0., 0.);
    app.save();
    assert_eq!(app.state(), "\"本\"".as_bytes());
    app.event(1, 5, 0., 0.);
    app.store();
    assert_eq!(app.state(), "\"本 Light 320×550 2\"".as_bytes());
}

#[test]
fn only_a_real_window_change_cancels_a_responsive_press() {
    let mut app = crate::responsive_runtime::<u32, _, (), _>(
        |s, ()| *s += 1,
        |s, window| button(format!("{} {s}", window.width), ()),
        None,
    );
    app.event(1000, 10, 360., 720.);
    app.start();
    app.event(1, 0, 0., 0.);
    for (scale, width, height) in [
        (1000, 360., 720.),
        (0, 360., 720.),
        (1000, f64::NAN, 720.),
        (1000, 1., f64::MAX),
        (1000, -1., 720.),
    ] {
        assert_eq!(app.event(scale, 10, width, height), 0);
    }
    app.event(1, 2, 0., 0.);
    app.event(1, 0, 0., 0.);
    app.event(1000, 10, 720., 360.);
    app.event(1, 2, 0., 0.);
    app.save();
    assert_eq!(app.state(), b"1");
}

#[test]
fn appearance_precedes_restore_and_preserves_the_draft() {
    fn form(value: &String, scheme: ColorScheme) -> View<String> {
        let color = match scheme {
            ColorScheme::Light => 0xff111111,
            ColorScheme::Dark => 0xffeeeeee,
        };
        input(value, "名前", |s| s)
            .color(color)
            .on_submit(format!("保存 {value}"))
    }
    let mut app = crate::themed_runtime::<String, _, _, _>(
        |value, text| {
            *value = text;
            Update::Draft
        },
        form,
        Some((|s| s, |s| s)),
    );
    assert_eq!(app.event(0, 9, 1., 1.), 1);
    assert_eq!(app.output(), &[9.0]);
    assert_eq!(app.event(0, 9, 1., 0.), 0);
    app.input(3).copy_from_slice(br#""a""#);
    app.load(3);
    let mut expected = Vec::new();
    form(&"a".to_owned(), ColorScheme::Dark).encode(None, &mut expected);
    assert_eq!(app.output(), expected);
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(1, 3);
    assert_eq!(app.event(0, 9, 1., 0.), 0);
    assert_eq!(app.event(1, 9, 0., 0.), 0);
    app.event(0, 9, 0., 0.);
    form(&"本".to_owned(), ColorScheme::Light).encode(None, &mut expected);
    assert_eq!(app.output(), expected);
    app.event(1, 5, 0., 0.);
    app.store();
    assert_eq!(app.state(), "\"保存 本\"".as_bytes());
}

#[test]
fn only_new_appearance_sensitive_screens_cancel_a_press() {
    let mut fixed = runtime::<u32, _, (), _>(|s, ()| *s += 1, |s| button(s.to_string(), ()), None);
    let mut adaptive = crate::themed_runtime::<u32, _, (), _>(
        |s, ()| *s += 1,
        |s, scheme| button(format!("{scheme:?} {s}"), ()),
        None,
    );
    assert_eq!(fixed.event(0, 9, 0., 1.), 0);
    assert_eq!(adaptive.event(0, 9, 0., 1.), 1);
    assert_eq!(adaptive.output(), &[9.0]);
    for app in [&mut fixed, &mut adaptive] {
        app.start();
        app.event(1, 0, 0., 0.);
        assert_eq!(app.event(0, 9, 0., 0.), 0);
        assert_eq!(app.event(2000, 10, 320., 725.), 0);
        app.event(1, 2, 0., 0.);
        app.save();
        assert_eq!(app.state(), b"1");
        app.event(1, 0, 0., 0.);
        app.event(0, 9, 1., 0.);
        app.event(1, 2, 0., 0.);
        app.save();
    }
    assert_eq!(fixed.state(), b"2");
    assert_eq!(adaptive.state(), b"1");
}

#[test]
fn images_send_names_and_dimensions_without_resending_unchanged_images() {
    let mut out = vec![];
    let thumbnail = |name, height| image::<()>(name, 80, height).accessibility_label("店📚");
    let first = thumbnail("A", 48);
    first.encode(None, &mut out);
    assert_eq!(
        out,
        [
            1.,
            64.,
            1.,
            0.,
            0.,
            16.,
            80.,
            48.,
            1.,
            65.,
            2.,
            '店' as u32 as f64,
            '📚' as u32 as f64
        ]
    );
    thumbnail("A", 48).encode(Some(&first), &mut out);
    assert!(out.is_empty());
    for updated in [
        thumbnail("B", 48),
        thumbnail("A", 52),
        thumbnail("A", 48).accessibility_label("  "),
    ] {
        updated.encode(Some(&first), &mut out);
        assert_eq!(out[0], 1.);
    }
    let page = |n| col([image::<()>("A", 80, 48).radius(8.).map(|_| 0), text(n)]);
    let old = page(1);
    old.encode(None, &mut out);
    assert_eq!(out[7], 74.);
    page(2).encode(Some(&old), &mut out);
    assert_eq!(out, [2., 3., 1., 50.]);
}

#[test]
fn row_and_column_keys_survive_mapping_and_force_a_rebuild_when_they_change() {
    let group = |id| {
        col([row([text("A")]).key(id).gap(2.)])
            .key(u32::MAX)
            .map(|(): ()| 1)
    };
    let mut out = vec![];
    let first = group(0);
    first.encode(None, &mut out);
    assert_eq!(&out[..8], &[1., 62., 1., 0., 0., 16., u32::MAX as f64, 1.]);
    assert_eq!(&out[8..15], &[63., 2., 0., 2., 16., 0., 1.]);
    group(0).encode(Some(&first), &mut out);
    assert!(out.is_empty());
    group(1).encode(Some(&first), &mut out);
    assert_eq!(out[0], 1.);
    assert_eq!(out[13], 1.);
    row([text::<()>("A")]).encode(None, &mut out);
    assert_eq!(&out[..7], &[1., 2., 1., 0., 0., 16., 1.]);
}

#[test]
fn an_appended_row_cannot_replace_a_keyed_row_with_the_same_text() {
    let item = |id| row([text("記録")]).key(id);
    let first = scroll([item(1)]).on_end_reached(());
    let mut out = vec![];
    assert!(scroll([item(1), item(2)]).append_rows(&first, 1, &mut out));
    assert_eq!(&out[..6], &[6., 1., 0., 1., 0., 63.]);
    assert!(!scroll([item(2), item(1)]).append_rows(&first, 1, &mut out));
}

#[test]
fn fields_capture_their_row_on_every_edit() {
    fn assert_send_sync<T: Send + Sync>(_: &T) {}
    let mut form = col((0..3).flat_map(|id| {
        let unit = format!("記録{id}");
        [
            input("", "名前", move |s| (id, s)),
            identifier_input("", "番号", "例", move |s| (id, format!("#{s}"))),
            text_area("", "本文", move |s| (id, format!("{unit}/{s}"))),
        ]
    }));
    assert_send_sync(&form);
    assert_eq!(form.change(5, "A"), Some((1, "A".into())));
    assert_eq!(form.change(3, "001"), Some((0, "#001".into())));
    assert_eq!(form.change(10, "書\n店"), Some((2, "記録2/書\n店".into())));
    assert_eq!(form.change(10, "本"), Some((2, "記録2/本".into())));
}

#[test]
fn mapping_nested_messages_preserves_the_view_and_all_actions() {
    let child = || {
        scroll([row([
            input("", "名前", |s| s).focus_next(),
            text_area("", "本文", |s| s).on_submit("保存".into()),
            button("閉じる", "閉じる".into()).selected(true),
            text("説明").selectable(),
        ])])
        .scroll_key(101)
        .on_end_reached("次".into())
        .on_back("戻る".into())
    };
    let mut bytes = Vec::new();
    let mut mapped = Vec::new();
    child().encode(None, &mut bytes);
    let section = String::from("図書館");
    let mut view = child()
        .map(move |s| format!("{section}/{s}"))
        .map(|s| (9, s));
    view.encode(None, &mut mapped);
    assert_eq!(bytes, mapped);
    let msg = |value: &str| (9, format!("図書館/{value}"));
    assert_eq!(view.change(3, "店"), Some(msg("店")));
    assert_eq!(view.submit_message(3), None);
    assert_eq!(view.change(4, "本\n📚"), Some(msg("本\n📚")));
    assert_eq!(view.submit_message(4), Some(&msg("保存")));
    assert_eq!(view.message(5), Some(&msg("閉じる")));
    assert_eq!(view.end_message(1), Some(&msg("次")));
    assert_eq!(view.back_message(), Some(&msg("戻る")));
}

#[test]
fn mapped_submit_uses_the_last_draft_in_the_right_row() {
    #[derive(Clone)]
    enum Field {
        Input(String),
        Save(String),
    }
    let mut app = runtime::<[String; 2], (usize, Field), (), _>(
        |rows, (i, field)| match field {
            Field::Input(value) => {
                rows[i] = value;
                Update::Draft
            }
            Field::Save(value) => {
                rows[i] = format!("保存{value}");
                Update::Render
            }
        },
        |rows| {
            col(rows.iter().enumerate().map(|(i, value)| {
                input(value, "記録", Field::Input)
                    .accessibility_label(format!("記録{i}"))
                    .on_submit(Field::Save(value.clone()))
                    .map(move |msg| (i, msg))
            }))
        },
        None,
    );
    app.start();
    for value in ["図", "図書館"] {
        let len = value.len() as u32;
        app.input(len).copy_from_slice(value.as_bytes());
        app.change(3, len);
    }
    app.event(3, 5, 0., 0.);
    app.save();
    assert_eq!(app.state(), r#"["","保存図書館"]"#.as_bytes());
}

#[test]
fn paragraphs_keep_the_complete_text_and_update_only_the_changed_properties() {
    let mut out = vec![];
    let normal = text::<()>("A").max_lines(2).max_lines(0);
    normal.encode(None, &mut out);
    assert_eq!(out, [1., 3., 1., 0., 0., 16., 1., 65.]);
    let line = |value| text::<()>(value).selectable().max_lines(2);
    let first = line("A\n📚");
    first.encode(None, &mut out);
    assert_eq!(
        out,
        [
            1.,
            61.,
            1.,
            0.,
            0.,
            16.,
            3.,
            65.,
            10.,
            '📚' as u32 as f64,
            1.,
            2.
        ]
    );
    line("B").encode(Some(&first), &mut out);
    assert_eq!(out, [2., 1., 1., 66.]);
    let page = |title| col([title, button("ok", 1).selected(true)]);
    let plain = page(text("A"));
    let rich = page(text("A").selectable().max_lines(1).bold());
    rich.encode(Some(&plain), &mut out);
    assert_eq!(&out[..3], &[5., 71., 2.]);
    assert_eq!(&out[out.len() - 4..], &[1., 65., 1., 1.]);
    plain.encode(Some(&rich), &mut out);
    assert_eq!(out, [5., 3., 2., 0., 0., 16., 1., 65.]);
    page(text("A").max_lines(2)).encode(Some(&plain), &mut out);
    assert_eq!(out, [5., 61., 2., 0., 0., 16., 1., 65., 0., 2.]);
}

#[test]
fn buttons_cannot_be_made_selectable() {
    let mut out = vec![];
    let button = button("A", 7).selectable();
    button.encode(None, &mut out);
    assert_eq!(out, [1., 4., 1., 8., 0., 16., 1., 65.]);
    assert_eq!(button.message(1), Some(&7));
}

#[test]
fn text_can_have_a_spoken_label_without_changing_the_visible_value() {
    let mut out = vec![];
    let title = text::<()>("P")
        .accessibility_label("📚Z")
        .selectable()
        .single_line(Ellipsis::Middle);
    title.encode(None, &mut out);
    assert_eq!(&out[..9], &[1., 69., 1., 0., 0., 16., 1., 80., 2.]);
    assert_eq!(&out[9..], &['📚' as u32 as f64, 90., 1., 1., 2.]);
    let mut plain = vec![];
    text::<()>("P")
        .selectable()
        .single_line(Ellipsis::Middle)
        .encode(None, &mut plain);
    title.accessibility_label("  ").encode(None, &mut out);
    assert_eq!(out, plain);

    let row = |value: &str, label: &str| {
        col([
            text(value).max_lines(2).accessibility_label(label),
            button("A", ()).checked(false),
        ])
    };
    let old = row("P", "B");
    let new = row("P", "C");
    new.encode(Some(&old), &mut out);
    assert_eq!(&out[..8], &[5., 69., 2., 0., 0., 16., 1., 80.]);
    assert_eq!(&out[8..], &[1., 67., 0., 0., 2.]);
    row("Q", "C").encode(Some(&new), &mut out);
    assert_eq!(out, [2., 2., 1., 81.]);
    row("P", "").encode(Some(&new), &mut out);
    assert_eq!(&out[..3], &[5., 61., 2.]);
}

#[test]
fn padding_updates_one_axis_and_can_be_reset() {
    let mut out = vec![];
    let uniform = text::<()>("A").padding(6.);
    let split = text::<()>("A").padding(6.).padding_vertical(2.);
    split.encode(None, &mut out);
    assert_eq!(out, [1., 483., 1., 6., 0., 16., 2., 1., 65.]);
    uniform.encode(Some(&split), &mut out);
    assert_eq!(out, [1., 3., 1., 6., 0., 16., 1., 65.]);
    split.padding(6.).encode(Some(&uniform), &mut out);
    assert!(out.is_empty());
    text::<()>("A")
        .padding_vertical(6.)
        .padding_horizontal(6.)
        .encode(Some(&uniform), &mut out);
    assert!(out.is_empty());

    let field = search_input("", "入力", |s| s)
        .accessibility_label("検索")
        .disabled(true)
        .grow()
        .padding_horizontal(12.);
    field.encode(None, &mut out);
    assert_eq!(&out[..8], &[1., 915., 1., 12., 0., 16., 0., 1.]);
    let action = button("B", 42).padding(10.).padding_vertical(4.);
    action.encode(None, &mut out);
    assert_eq!(out, [1., 484., 1., 10., 0., 16., 4., 1., 66.]);
    assert_eq!(action.message(1), Some(&42));
    let checked = action.checked(true);
    button("B", 42)
        .padding(8.)
        .checked(true)
        .encode(Some(&checked), &mut out);
    assert_eq!(&out[..8], &[5., 8., 1., 8., 0., 16., 1., 66.]);
}

#[test]
fn single_line_preserves_the_label_and_resets_with_max_lines() {
    let mut out = vec![];
    let title = "A📚B";
    let start = text::<()>(title).selectable().single_line(Ellipsis::Start);
    start.encode(None, &mut out);
    assert_eq!(&out[..6], &[1., 67., 1., 0., 0., 16.]);
    assert_eq!(&out[6..], &[3., 65., '📚' as u32 as f64, 66., 1., 1.]);
    let action = |position| button(title, 4).single_line(position).checked(true);
    let item = action(Ellipsis::Middle);
    item.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 68.]);
    assert_eq!(&out[10..], &[0., 1., -1., 0., 2.]);
    assert_eq!(item.message(1), Some(&4));
    let first = action(Ellipsis::Start);
    first.encode(Some(&item), &mut out);
    assert_eq!(&out[..2], &[5., 68.]);
    assert_eq!(out.last(), Some(&1.));
    let last = action(Ellipsis::End);
    last.encode(Some(&first), &mut out);
    assert_eq!(&out[..2], &[5., 66.]);
    assert_eq!(out.last(), Some(&1.));
    item.max_lines(3).encode(Some(&last), &mut out);
    assert_eq!(out.last(), Some(&3.));
    let plain = text::<()>(title);
    start.max_lines(0).encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 61.]);
    assert_eq!(&out[10..], &[1., 0.]);
    text::<()>(title)
        .single_line(Ellipsis::Middle)
        .max_lines(0)
        .encode(Some(&plain), &mut out);
    assert!(out.is_empty());
}

#[test]
fn button_lines_preserve_the_label_state_and_action() {
    let item = |lines| button("文📚", 7).max_lines(lines);
    let mut out = vec![];
    let plain = item(2).max_lines(0);
    let first = item(1);
    first.encode(None, &mut out);
    assert_eq!(out[0..6], [1., 66., 1., 8., 0., 16.]);
    assert_eq!(&out[6..9], &[2., '文' as u32 as f64, '📚' as u32 as f64]);
    assert_eq!(&out[9..], &[0., -1., -1., 0., 1.]);
    assert_eq!(first.message(1), Some(&7));
    item(2).encode(Some(&first), &mut out);
    assert_eq!(&out[..2], &[5., 66.]);
    assert_eq!(out.last(), Some(&2.));
    plain.encode(Some(&first), &mut out);
    assert_eq!(&out[..2], &[5., 4.]);
    assert_eq!(out.len(), 9);
    let locked = item(1)
        .checked(true)
        .accessibility_label("本")
        .disabled(true)
        .bold()
        .map(|id| id + 1);
    locked.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 76.]);
    assert_eq!(
        &out[out.len() - 6..],
        &[1., '本' as u32 as f64, 1., -1., 1., 1.]
    );
    assert!(locked.message(1).is_none());
}

#[test]
fn search_keeps_query_label_and_action_when_mapped() {
    let mut out = vec![];
    let plain = input("", "例", |s| s);
    let search = |value: &str| search_input(value, "例", |s| s);
    let first = search("0");
    first.encode(Some(&plain), &mut out);
    assert_eq!(&out[..2], &[1., 305.]);
    let hint = '例' as u32 as f64;
    assert_eq!(&out[6..], &[1., 48., 1., hint, 1., hint]);
    let query = search("0📚");
    query.encode(Some(&first), &mut out);
    assert_eq!(out, [3., 1., 2., 48., '📚' as u32 as f64]);
    let mut action = search("0📚")
        .accessibility_label("本")
        .on_submit("検索".into())
        .map(Some);
    action.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 325.]);
    assert_eq!(out.last(), Some(&('本' as u32 as f64)));
    assert_eq!(action.change(1, "007"), Some(Some("007".into())));
    assert_eq!(action.submit_message(1), Some(&Some("検索".into())));
    let mut locked = action.disabled(true);
    locked.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 425.]);
    assert!(locked.submit_message(1).is_none());
    assert!(locked.change(1, "遅延").is_none());
}

#[test]
fn search_can_advance_and_fall_back_to_the_placeholder() {
    let mut out = vec![];
    let field = search_input("", "店", |s| s)
        .accessibility_label("名前")
        .accessibility_label(" ")
        .focus_next()
        .background(0xff123456);
    field.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 355.]);
    assert_eq!(out.last(), Some(&('店' as u32 as f64)));
    assert!(field.submit_message(1).is_none());
}

#[test]
fn fullscreen_input_can_be_disabled_per_field() {
    let mut out = Vec::new();
    let original = input("A", "名前", |s| s);
    let inline = |value: &str| {
        input(value, "名前", |s| s)
            .disable_fullscreen_input()
            .disable_fullscreen_input()
            .map(Some)
    };
    let before = original.map(Some);
    let mut after = inline("A");
    after.encode(Some(&before), &mut out);
    assert_eq!(&out[..2], &[1., 245.]);
    before.encode(Some(&after), &mut out);
    assert_eq!(&out[..2], &[1., 5.]);
    inline("B").encode(Some(&after), &mut out);
    assert_eq!(out, [3., 1., 1., 66.]);
    assert_eq!(after.change(1, "B"), Some(Some("B".to_owned())));

    let area = text_area("", "説明", |s| s)
        .focus_next()
        .background(0xff123456)
        .disable_fullscreen_input();
    area.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 350.]);
    let code = identifier_input("", "番号", "000", |s| s)
        .disable_fullscreen_input()
        .on_submit("保存".into());
    code.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 267.]);
    assert_eq!(code.submit_message(1).unwrap(), "保存");
    text::<()>("説明")
        .disable_fullscreen_input()
        .encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 3.]);
}

#[test]
fn disabling_an_inline_field_keeps_the_keyboard_setting() {
    let field = |locked| {
        text_area("確認", "メモ", |s| s)
            .on_submit("保存".to_owned())
            .disabled(locked)
            .disable_fullscreen_input()
            .map(Some)
    };
    let mut out = Vec::new();
    let mut locked = field(true);
    locked.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 420.]);
    assert!(locked.submit_message(1).is_none());
    assert!(locked.change(1, "追記").is_none());
    let mut enabled = field(false);
    enabled.encode(Some(&locked), &mut out);
    assert_eq!(&out[..2], &[1., 320.]);
    assert_eq!(enabled.change(1, "追記"), Some(Some("追記".to_owned())));
    assert_eq!(enabled.submit_message(1), Some(&Some("保存".to_owned())));
}

#[test]
fn multiline_preserves_newlines_and_keeps_its_label_and_keyboard_action() {
    let mut out = vec![];
    let area = |value: &str| text_area(value, "例", |s| s).accessibility_label("本文");
    let old = area("a");
    old.encode(None, &mut out);
    assert_eq!(&out[..2], &[1., 60.]);
    assert_eq!(
        &out[6..],
        &[
            1.,
            97.,
            1.,
            '例' as u32 as f64,
            2.,
            '本' as u32 as f64,
            '文' as u32 as f64
        ]
    );
    let updated = area("a\n📚");
    updated.encode(Some(&old), &mut out);
    assert_eq!(out, [3., 1., 3., 97., 10., '📚' as u32 as f64]);
    let mut next = area("").focus_next().background(0xff123456);
    next.encode(Some(&updated), &mut out);
    assert_eq!(&out[..2], &[1., 110.]);
    assert_eq!(next.change(1, "a\n\nb"), Some("a\n\nb".to_owned()));
    assert_eq!(next.submit_message(1), None);
    let last = area("").accessibility_label(" ").on_submit("save".into());
    last.encode(Some(&next), &mut out);
    assert_eq!(&out[..2], &[1., 80.]);
    assert_eq!(&out[out.len() - 2..], &[1., '例' as u32 as f64]);
    assert_eq!(last.submit_message(1).unwrap(), "save");
}

#[test]
fn back_applies_only_the_root_message_even_when_the_picture_stays_the_same() {
    let mut app = runtime::<u32, _, (), _>(
        |state, msg| *state = msg,
        |state| {
            let screen = col([button("Edit", 8).on_back(9)]);
            if *state == 0 {
                screen.on_back(1)
            } else {
                screen
            }
        },
        None,
    );
    assert_eq!(app.event(0, 8, 0., 0.), 0);
    app.start();
    assert_eq!(app.event(1, 8, 0., 0.), 0);
    app.event(2, 0, 6., 2.);
    assert_eq!(app.event(0, 8, 0., 0.), 1);
    assert_eq!(app.output(), [8.]);
    app.event(2, 2, 6., 2.);
    assert_eq!(app.event(0, 8, 0., 0.), 0);
    app.save();
    assert_eq!(app.state(), b"1");
}

#[test]
fn back_uses_the_last_character_of_a_draft() {
    #[derive(Clone)]
    enum Msg {
        Type(String),
        Leave(String),
    }
    let mut app = runtime::<String, _, (), _>(
        |state, msg| match msg {
            Msg::Type(text) => {
                *state = text;
                Update::Draft
            }
            Msg::Leave(text) => {
                *state = format!("!{text}");
                Update::ViewOnly
            }
        },
        |value| input(value, "", Msg::Type).on_back(Msg::Leave(value.clone())),
        None,
    );
    app.start();
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(1, 3);
    assert_eq!(app.output(), [4.]);
    app.event(0, 8, 0., 0.);
    assert_eq!(app.output(), [4., 3., 1., 2., 33., '本' as u32 as f64]);
}

#[test]
fn remount_renders_current_state_and_cancels_the_old_press() {
    let mut app = runtime::<u32, _, (), _>(
        |value, next| *value = next,
        |value| button(value.to_string(), value + 1),
        None,
    );
    app.start();
    app.event(1, 0, 0., 0.);
    app.event(1, 2, 0., 0.);
    app.event(1, 0, 0., 0.);
    assert_eq!(app.event(1, 7, 0., 0.), 0);
    app.event(1, 0, 0., 0.);
    let mut expected = Vec::new();
    button("1", 2).encode(None, &mut expected);
    assert_eq!(app.event(0, 7, 0., 0.) as usize, expected.len());
    assert_eq!(app.output(), expected);
    assert_eq!(app.event(1, 2, 0., 0.), 0);
    app.save();
    assert_eq!(app.state(), b"1");
}

#[test]
fn unchanged_screen_replaces_the_message_without_rendering() {
    let mut app = runtime::<_, _, (), _>(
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
fn view_only_keeps_text_patches_and_skips_storage() {
    let mut app = runtime::<u32, _, (), _>(
        |page, next| {
            *page = next;
            Update::ViewOnly
        },
        |page| col([text(page), button("Next", page + 1)]),
        None,
    );
    app.start();
    for &digit in b"12" {
        app.event(3, 0, 0., 0.);
        app.event(3, 2, 0., 0.);
        assert_eq!(app.output(), [4., 2., 2., 1., f64::from(digit)]);
    }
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
fn button_labels_and_states_are_optional() {
    let mut output = Vec::new();
    let plain = button("A", ());
    let same = button("A", ()).accessibility_label("  ").disabled(false);
    plain.encode(None, &mut output);
    assert_eq!(output, [1., 4., 1., 8., 0., 16., 1., 65.]);
    same.encode(Some(&plain), &mut output);
    assert!(output.is_empty());

    let check = button("A", 1)
        .accessibility_label("📚")
        .checked(false)
        .selected(true)
        .disabled(true);
    check.encode(None, &mut output);
    assert_eq!(
        output,
        [1., 8., 1., 8., 0., 16., 1., 65., 1., 128218., 0., 1., 1.]
    );
    assert_eq!(check.message(1), None);
    let enabled = check.disabled(false);
    assert_eq!(enabled.message(1), Some(&1));
    let filter = button("すべて", ()).selected(false);
    filter.encode(None, &mut output);
    assert_eq!(&output[output.len() - 3..], &[-1., 0., 0.]);
    text::<()>("A")
        .accessibility_label("B")
        .checked(true)
        .disabled(true)
        .selected(true)
        .encode(Some(&text("A").accessibility_label("B")), &mut output);
    assert!(output.is_empty());
    col::<()>([])
        .accessibility_label("B")
        .encode(Some(&col([])), &mut output);
    assert!(output.is_empty());
}

#[test]
fn patches_keep_the_same_checkbox_and_restyle_its_title() {
    let task = |icon, checked| {
        button(icon, ())
            .checked(checked)
            .accessibility_label("返却")
    };
    let old = row([task("○", false), text("本")]);
    let next = row([task("✓", true), text("本").strike()]);
    let mut output = Vec::new();
    next.encode(Some(&old), &mut output);
    assert_eq!(&output[..3], &[5., 8., 2.]);
    assert_eq!(&output[11..17], &[1., -1., 0., 5., 13., 3.]);
    assert_eq!(&output[output.len() - 4..], &[1., 0., 1., 26412.]);
    for replacement in [
        button("○", ()).accessibility_label("返却"),
        button("○", ()).checked(false).accessibility_label("予約"),
    ] {
        row([replacement, text("本")]).encode(Some(&old), &mut output);
        assert_eq!(output[0], 1.);
    }
}

#[test]
fn disabled_buttons_cannot_send_messages() {
    let mut app = runtime::<u32, _, (), _>(
        |count, ()| *count += 1,
        |count| button("保存", ()).disabled(*count > 0),
        None,
    );
    app.start();
    for _ in 0..2 {
        app.event(1, 0, 0., 0.);
        app.event(1, 2, 0., 0.);
    }
    app.save();
    assert_eq!(app.state(), b"1");
}

#[test]
fn text_style_changes_keep_the_old_format_without_button_options() {
    let old = col([text(0).size(48.), button("+", ())]);
    let next = col([text(1).size(96.), button("+", ())]);
    let mut output = Vec::new();
    next.encode(Some(&old), &mut output);
    let mut full = Vec::new();
    next.encode(None, &mut full);
    assert_eq!(output, full);

    let old = col([text(0).size(48.), button("+", ()).selected(false)]);
    let next = col([text(1).size(96.), button("+", ()).selected(false)]);
    next.encode(Some(&old), &mut output);
    assert_eq!(&output[..3], &[5., 3., 2.]);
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
    let mut app = runtime::<_, _, (), _>(|state: &mut u32, ()| *state += 1, |s| text(*s), None);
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
fn field_labels_and_next_keys_keep_the_input_mode() {
    let mut output = Vec::new();
    let first = input("", "年", |s| s)
        .accessibility_label("開始")
        .focus_next();
    first.encode(None, &mut output);
    assert_eq!(&output[..2], &[1., 49.]);
    assert_eq!(
        &output[6..],
        &[
            0.,
            1.,
            '年' as u32 as f64,
            2.,
            '開' as u32 as f64,
            '始' as u32 as f64
        ]
    );
    let updated = input("2", "年", |s| s)
        .focus_next()
        .accessibility_label("開始");
    updated.encode(Some(&first), &mut output);
    assert_eq!(output, [3., 1., 1., 50.]);
    let last = input("2", "年", |s| s)
        .focus_next()
        .on_submit("保存".into())
        .accessibility_label("開始");
    last.encode(Some(&updated), &mut output);
    assert_eq!(&output[..2], &[1., 29.]);
    assert_eq!(last.submit_message(1).map(String::as_str), Some("保存"));
    let next = last.focus_next();
    assert!(next.submit_message(1).is_none());
    next.encode(Some(&updated), &mut output);
    assert!(output.is_empty());
    let number = identifier_input("0", "会員番号", "例", |s| s)
        .accessibility_label("ID")
        .focus_next()
        .bold();
    number.encode(None, &mut output);
    assert_eq!(&output[..2], &[1., 57.]);
    assert!(output.ends_with(&[2., 73., 68.]));
    input("", "年", |s| s)
        .accessibility_label("  ")
        .encode(None, &mut output);
    assert_eq!(&output[..2], &[1., 5.]);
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
fn submit_uses_the_current_action_and_cancels_a_pending_press() {
    let mut app = runtime::<u32, u32, (), _>(
        |value, msg| *value = msg,
        |value| {
            col([
                input("", "名前", |_| 10).on_submit(value + 1),
                identifier_input("", "番号", "例", |_| 20).on_submit(value + 2),
                input("", "メモ", |_| 30),
                button("消去", 0),
            ])
        },
        None,
    );
    app.start();
    app.event(5, 0, 0., 0.);
    assert_eq!(app.event(2, 5, 0., 0.), 0);
    app.event(5, 2, 0., 0.);
    app.event(3, 5, 0., 0.);
    app.event(2, 0, 0., 0.);
    app.event(2, 2, 0., 0.);
    for id in [0, 1, 4, 5, 6] {
        app.event(id, 5, 0., 0.);
    }
    app.save();
    assert_eq!(app.state(), b"3");
}

#[test]
fn scroll_appends_only_new_rows_when_the_renderer_supports_it() {
    for capability in [0., 6.] {
        let mut app = runtime::<usize, usize, (), _>(
            |page, value| {
                *page = value;
                Update::ViewOnly
            },
            |page| {
                let mut rows: Vec<_> = (0..=*page)
                    .map(|i| row([text(i), button("詳細", i)]))
                    .collect();
                if *page < 2 {
                    rows.push(button("続き", page + 1));
                }
                let list = scroll(rows).scroll_key(3);
                col([
                    text("一覧"),
                    if *page < 2 {
                        list.on_end_reached(page + 1)
                    } else {
                        list
                    },
                ])
            },
            None,
        );
        app.start();
        for (id, more) in [(7., 1.), (10., 0.)] {
            app.event(3, 6, capability, 0.);
            if capability == 0. {
                assert_eq!(&app.output()[..2], [4., 1.]);
            } else {
                assert_eq!(
                    &app.output()[..8],
                    [4., 6., 3., 1., more + 1., more, 2., id]
                );
            }
        }
        assert_eq!(app.event(3, 6, capability, 0.), 0);
        app.event(9, 0, 0., 0.);
        app.event(9, 2, 0., 0.);
        app.save();
        assert_eq!(app.state(), b"1");
    }
}

#[test]
fn only_unchanged_lists_at_the_end_can_keep_their_rows() {
    let mut output = Vec::new();
    let old = col([text("表題"), scroll([text("先頭")]).on_end_reached(1)]);
    let append = col([text("表題"), scroll([text("先頭"), text("次")])]);
    assert!(append.append_rows(&old, 3, &mut output));
    assert_eq!(&output[..7], [6., 3., 0., 1., 0., 3., 5.]);
    for other in [
        col([text("変更"), scroll([text("先頭"), text("次")])]),
        col([text("表題"), scroll([text("変更"), text("次")])]),
        col([
            text("表題"),
            scroll([text("先頭"), text("次")]).scroll_key(2),
        ]),
        col([text("表題"), scroll([text("先頭"), text("次")]).padding(1.)]),
        col([
            text("表題"),
            scroll([text("先頭"), input("", "名前", |_| 1)]),
        ]),
        col([text("表題"), scroll([text("先頭"), scroll([text("次")])])]),
    ] {
        assert!(!other.append_rows(&old, 3, &mut output));
    }
    let old = col([scroll([text("先頭")]).on_end_reached(1), text("後ろ")]);
    let next = col([scroll([text("先頭"), text("次")]), text("後ろ")]);
    assert!(!next.append_rows(&old, 2, &mut output));
}

#[test]
fn reaching_the_end_uses_the_latest_message_for_the_target_list() {
    let mut app = runtime::<u32, u32, (), _>(
        |state, value| *state = value,
        |state| {
            let mut list = scroll([text("項目")]).scroll_key(3);
            if *state < 2 {
                list = list.on_end_reached(state + 1);
            }
            col([list, scroll([text("別の一覧")])])
        },
        None,
    );
    app.start();
    assert_eq!(app.output()[7], 26.);
    for id in [0, 1, 3, 4, 5, 6] {
        assert_eq!(app.event(id, 6, 0., 0.), 0);
    }
    assert_eq!(app.event(2, 5, 0., 0.), 0);
    assert_eq!(app.event(2, 6, 0., 0.), 0);
    app.save();
    assert_eq!(app.state(), b"1");
    assert_ne!(app.event(2, 6, 0., 0.), 0);
    assert_eq!(app.output()[7], 6.);
    assert_eq!(app.event(2, 6, 0., 0.), 0);
    app.save();
    assert_eq!(app.state(), b"2");
}

#[test]
fn changing_submit_support_rebuilds_the_field_but_changing_the_message_does_not() {
    let mut output = Vec::new();
    for (number, kind) in [(false, 5.), (true, 17.)] {
        let field = || {
            if number {
                identifier_input("a", "ID", "b", |s| s).bold()
            } else {
                input("a", "b", |s| s)
            }
        };
        let submitting = field().on_submit("送信".into());
        submitting.encode(Some(&field()), &mut output);
        assert_eq!(&output[..2], &[1., kind + 20.]);
        field().encode(Some(&submitting), &mut output);
        assert_eq!(&output[..2], &[1., kind]);
        let changed = field().on_submit("変更".into());
        changed.encode(Some(&submitting), &mut output);
        assert!(output.is_empty());
    }
}

#[test]
fn native_edits_are_not_echoed_but_a_reset_clears_the_field() {
    let mut app = runtime::<String, String, (), _>(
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
    let mut app =
        runtime::<String, String, (), _>(|_, _| {}, |value| input(value, "", |s| s), None);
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
fn drafts_skip_the_view_until_an_action_needs_its_latest_message() {
    use std::cell::Cell;
    thread_local! {
        static VIEWS: Cell<usize> = const { Cell::new(0) };
    }
    #[derive(Clone)]
    enum Msg {
        Type(String),
        Save(String),
    }
    type State = (String, String);
    let mut app = runtime::<State, Msg, String, _>(
        |s, msg| {
            match msg {
                Msg::Type(value) => s.0 = value,
                Msg::Save(value) => {
                    s.0.clear();
                    s.1 = value;
                }
            }
            // 決定キーやボタンは戻り値にかかわらず画面に反映される。
            Update::Draft
        },
        |s| {
            VIEWS.set(VIEWS.get() + 1);
            col([
                input(&s.0, "名前", Msg::Type).on_submit(Msg::Save(s.0.clone())),
                button("保存", Msg::Save(s.0.clone())),
                text(&s.1),
            ])
        },
        Some((|s| &s.1, |v| (String::new(), v))),
    );
    app.start();
    for (index, word) in ["日曜", "月曜"].into_iter().enumerate() {
        let before = VIEWS.get();
        for value in ["仮", word] {
            let len = value.len() as u32;
            app.input(len).copy_from_slice(value.as_bytes());
            assert_eq!(app.change(2, len), 1);
            assert_eq!(app.output(), [4.]);
        }
        assert_eq!(VIEWS.get(), before);
        if index == 0 {
            app.event(2, 5, 0., 0.);
        } else {
            app.event(3, 0, 0., 0.);
            app.event(3, 2, 0., 0.);
        }
        assert_eq!(&app.output()[..3], &[3., 2., 0.]);
        app.store();
        assert_eq!(app.state(), format!("\"{word}\"").as_bytes());
    }
}

#[test]
fn only_draft_changes_keep_the_current_press() {
    type State = (String, String);
    #[derive(Clone)]
    enum Msg {
        Type(String),
        Save(String),
    }
    let mut app = runtime::<State, Msg, String, _>(
        |s, msg| match msg {
            Msg::Type(input) => {
                s.0 = input;
                if s.0.is_empty() {
                    Update::ViewOnly
                } else {
                    Update::Draft
                }
            }
            Msg::Save(value) => {
                s.1 = value;
                Update::Render
            }
        },
        |s| {
            col([
                input(&s.0, "名前", Msg::Type),
                button("保存", Msg::Save(s.0.clone())),
            ])
        },
        Some((|s| &s.1, |value| (String::new(), value))),
    );
    app.start();
    app.event(3, 0, 10., 5.);
    for &c in b"ab" {
        app.input(1)[0] = c;
        app.change(2, 1);
    }
    app.event(3, 2, 12., 5.);
    app.store();
    assert_eq!(app.state(), br#""b""#);

    for (value, phase) in [("c", 3), ("d", 1), ("", 1)] {
        app.event(3, 0, 10., 5.);
        let len = value.len() as u32;
        app.input(len).copy_from_slice(value.as_bytes());
        app.change(2, len);
        let x = if value == "d" { 40. } else { 10. };
        app.event(3, phase, x, 5.);
        app.event(3, 2, 10., 5.);
        app.store();
        assert_eq!(app.state(), br#""b""#);
    }
}

#[test]
fn only_hot_reload_preserves_the_draft() {
    type State = (Vec<u32>, String);
    let mut app = runtime::<State, String, Vec<u32>, _>(
        |state, msg| {
            state.1 = msg;
            Update::Draft
        },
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
    let mut app = runtime::<State, (), State, _>(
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

#[test]
fn disabled_inputs_ignore_changes_and_submit_until_enabled() {
    let fields = [
        input("A", "店名", |v| v),
        input("A", "店名", |v| v).accessibility_label("店"),
        identifier_input("A", "番号", "見本", |v| v),
        text_area("A", "メモ", |v| v),
    ];
    for (field, tag) in fields.into_iter().zip([125., 129., 127., 180.]) {
        let mut output = Vec::new();
        let mut field = field
            .disabled(true)
            .on_submit("送信".to_owned())
            .map(|msg| (7, msg));
        assert_eq!(field.change(1, "変更"), None);
        assert_eq!(field.submit_message(1), None);
        field.encode(None, &mut output);
        assert_eq!(&output[..2], &[1., tag]);
        let mut enabled = field.disabled(false);
        assert_eq!(enabled.submit_message(1), Some(&(7, "送信".to_owned())));
        assert_eq!(enabled.change(1, "変更"), Some((7, "変更".to_owned())));
    }
}

#[test]
fn disabling_the_same_field_rebuilds_it_but_new_text_is_a_patch() {
    let field = |value: &str, disabled| {
        input(value, "店名", |s| s)
            .bold()
            .focus_next()
            .disabled(disabled)
    };
    let mut output = Vec::new();
    let enabled = field("a", false);
    let locked = field("a", true);
    locked.encode(Some(&enabled), &mut output);
    assert_eq!(&output[..2], &[1., 135.]);
    enabled.encode(Some(&locked), &mut output);
    assert_eq!(&output[..2], &[1., 55.]);
    field("b", true).encode(Some(&locked), &mut output);
    assert_eq!(output, [3., 1., 1., 98.]);
}

#[test]
fn focus_events_survive_mapping_and_use_the_current_draft() {
    #[derive(Clone)]
    enum Field {
        Edit(String),
        Focus(bool, String),
    }
    let mut app = runtime::<[String; 2], (usize, Field), (), _>(
        |rows, (i, msg)| match msg {
            Field::Edit(value) => {
                rows[i] = value;
                Update::Draft
            }
            Field::Focus(active, value) => {
                rows[1 - i] = format!("{active}:{value}");
                Update::Render
            }
        },
        |rows| {
            col(rows.iter().enumerate().map(|(i, value)| {
                let current = value.clone();
                input(value, "店名", Field::Edit)
                    .on_focus_change(move |active| Field::Focus(active, current.clone()))
                    .map(move |event| (i, event))
            }))
        },
        None,
    );
    app.start();
    assert_eq!(app.event(3, 14, 2., 0.), 0);
    assert_eq!(app.event(7, 14, 1., 0.), 0);
    assert_eq!(app.event(1, 14, 0., 0.), 0);
    app.event(3, 14, 1., 0.);
    app.save();
    assert_eq!(app.state(), br#"["true:",""]"#);
    for edited in ["書", "書店📚"] {
        let len = edited.len() as u32;
        app.input(len).copy_from_slice(edited.as_bytes());
        app.change(3, len);
    }
    app.event(3, 14, 0., 0.);
    app.save();
    assert_eq!(app.state(), r#"["false:書店📚","書店📚"]"#.as_bytes());
}

#[test]
fn auto_focus_changes_only_the_requested_editable_field() {
    let name = |value, active| input(value, "店名", |_| true).auto_focus(active);
    let waiting = name("本店", false);
    let selected = name("本店", true);
    let mut buf = Vec::new();
    selected.encode(Some(&waiting), &mut buf);
    assert_eq!(&buf[..2], &[1., 1925.]);
    assert_eq!(selected.focus_message(1, true), None);
    waiting.encode(Some(&selected), &mut buf);
    assert_eq!(&buf[..2], &[1., 5.]);
    name("支店", true).encode(Some(&selected), &mut buf);
    assert_eq!(&buf[..2], &[3., 1.]);
    let locked = name("本店", true).disabled(true);
    locked.encode(Some(&selected), &mut buf);
    assert_eq!(&buf[..2], &[1., 125.]);
    name("本店", false)
        .disabled(true)
        .encode(Some(&locked), &mut buf);
    assert!(buf.is_empty());
    selected.encode(Some(&locked), &mut buf);
    assert_eq!(&buf[..2], &[1., 1925.]);

    let mapped = search_input("", "店名", |_| true)
        .auto_focus(true)
        .on_focus_change(|active| active)
        .focus_next()
        .padding_horizontal(7.)
        .map(u8::from);
    mapped.encode(None, &mut buf);
    assert_eq!(buf[1], 1920. + 960. + 480. + 240. + 65. + 40.);
    assert_eq!(mapped.focus_message(1, true), Some(1));
    text_area("", "メモ", |_| true)
        .auto_focus(true)
        .auto_focus(false)
        .encode(None, &mut buf);
    assert_eq!(buf[1], 60.);
}

#[test]
fn length_limits_keep_stored_text_and_survive_mapping() {
    let field = |value: &str, length| {
        input(value, "名", |s| s)
            .max_length(length)
            .map(|s| s.len())
    };
    let mut out = Vec::new();
    let original = field("東京📚", 0);
    let shorter = field("東京📚", 2);
    shorter.encode(Some(&original), &mut out);
    assert_eq!(&out[..2], &[1., 3845.]);
    assert_eq!(
        &out[6..],
        &[
            3.,
            0x6771 as f64,
            0x4eac as f64,
            0x1f4da as f64,
            1.,
            0x540d as f64,
            2.
        ]
    );
    field("東京", 2).encode(Some(&shorter), &mut out);
    assert_eq!(&out[..3], &[3., 1., 2.]);
    field("東京📚", 1).encode(Some(&shorter), &mut out);
    assert_eq!(&out[..2], &[1., 3845.]);
    assert_eq!(out.last(), Some(&1.));
    original.encode(Some(&shorter), &mut out);
    let mut plain = Vec::new();
    input("東京📚", "名", |s| s).encode(None, &mut plain);
    assert_eq!(out, plain);
    field("東京📚", 4).max_length(0).encode(None, &mut out);
    assert_eq!(out, plain);

    let search = search_input("", "検索", |_| true)
        .on_focus_change(|active| active)
        .focus_next()
        .auto_focus(true)
        .padding_horizontal(7.)
        .max_length(u16::MAX)
        .map(u8::from);
    search.encode(None, &mut out);
    assert_eq!(out[1], 3840. + 1920. + 960. + 480. + 240. + 65. + 40.);
    assert_eq!(out.last(), Some(&65535.));
    assert_eq!(search.focus_message(1, true), Some(1));
    text_area("本", "メモ", |s| s)
        .max_length(8)
        .disabled(true)
        .encode(None, &mut out);
    assert_eq!(out[1], 3840. + 120. + 60.);
    assert_eq!(out.last(), Some(&8.));
    let title: View<()> = text("本");
    text("本").max_length(8).encode(Some(&title), &mut out);
    assert!(out.is_empty());
}

#[test]
fn focus_events_are_opt_in_and_disabled_fields_ignore_them() {
    let simple = input("本店", "店名", |_| true);
    let watched = input("本店", "店名", |_| true).on_focus_change(|active| active);
    let locked = input("本店", "店名", |_| true)
        .on_focus_change(|active| active)
        .disabled(true);
    let mut buf = Vec::new();
    simple.encode(None, &mut buf);
    assert_eq!(buf[1], 5.);
    assert_eq!(simple.focus_message(1, true), None);
    watched.encode(Some(&simple), &mut buf);
    assert_eq!(&buf[..2], &[1., 965.]);
    assert_eq!(watched.focus_message(1, false), Some(false));
    assert_eq!(watched.focus_message(1, true), Some(true));
    simple.encode(Some(&watched), &mut buf);
    assert_eq!(&buf[..2], &[1., 5.]);
    locked.encode(Some(&watched), &mut buf);
    assert_eq!(&buf[..2], &[1., 125.]);
    assert_eq!(locked.focus_message(1, true), None);
    assert_eq!(locked.focus_message(1, false), None);
    search_input("", "検索", |_| true)
        .on_focus_change(|active| active)
        .on_submit(false)
        .padding_horizontal(9.)
        .encode(None, &mut buf);
    assert_eq!(buf[1], 960. + 480. + 240. + 65. + 20.);
}

#[test]
fn losing_focus_during_a_press_keeps_the_original_button_action() {
    #[derive(Clone)]
    enum Msg {
        Focus(bool),
        Pick(bool),
    }
    let mut app = runtime::<(bool, Option<bool>), Msg, (), _>(
        |state, msg| {
            match msg {
                Msg::Focus(active) => state.0 = active,
                Msg::Pick(active) => state.1 = Some(active),
            }
            Update::Render
        },
        |state| {
            col([
                input("", "店名", |_| Msg::Focus(true)).on_focus_change(Msg::Focus),
                text(state.0),
                button("追加", Msg::Pick(state.0)),
            ])
        },
        None,
    );
    app.start();
    app.event(2, 14, 1., 0.);
    app.event(4, 0, 0., 0.);
    app.event(2, 14, 0., 0.);
    assert_eq!(app.output()[0], 11.);
    app.event(4, 2, 0., 0.);
    app.save();
    assert_eq!(app.state(), b"[false,true]");
}

#[test]
fn headings_keep_text_and_labels_when_updated() {
    let mut out = vec![];
    let plain = text::<()>("A");
    let heading = text::<()>("A").heading();
    heading.encode(None, &mut out);
    assert_eq!(out, [1., 61., 1., 0., 0., 16., 1., 65., 2., 0.]);
    heading.encode(Some(&plain), &mut out);
    assert_eq!(out, [1., 61., 1., 0., 0., 16., 1., 65., 2., 0.]);
    text("B").heading().encode(Some(&heading), &mut out);
    assert_eq!(out, [2., 1., 1., 66.]);
    plain.encode(Some(&heading), &mut out);
    assert_eq!(out, [1., 3., 1., 0., 0., 16., 1., 65.]);

    let named = text::<u32>("B")
        .selectable()
        .heading()
        .accessibility_label("📚")
        .single_line(Ellipsis::Middle)
        .heading()
        .map(|_| ());
    named.encode(Some(&heading), &mut out);
    assert_eq!(&out[..3], &[1., 69., 1.]);
    assert_eq!(&out[6..], &[1., 66., 1., '📚' as u32 as f64, 1., 3., 2.]);
    heading.encode(Some(&named), &mut out);
    assert_eq!(&out[6..], &[1., 65., 2., 0.]);

    let page = |title| col([title, button("ok", ()).selected(true)]);
    let old = page(plain);
    let new = page(heading);
    new.encode(Some(&old), &mut out);
    assert_eq!(out, [5., 61., 2., 0., 0., 16., 1., 65., 2., 0.]);
    old.encode(Some(&new), &mut out);
    assert_eq!(out, [5., 3., 2., 0., 0., 16., 1., 65.]);
}

#[test]
fn marking_a_control_as_a_heading_preserves_its_action() {
    let mut out = vec![];
    let control = button("A", 7).heading();
    control.encode(None, &mut out);
    assert_eq!(out, [1., 4., 1., 8., 0., 16., 1., 65.]);
    assert_eq!(control.message(1), Some(&7));
}

#[test]
fn keyboard_choice_is_independent_of_input_value_and_length() {
    use KeyboardType::*;
    let mut out = Vec::new();
    let make = |keyboard, value: &str| {
        input(value, "番号", |s| s)
            .keyboard_type(keyboard)
            .map(|s| s.len())
    };
    for (code, keyboard) in [Default, NumberPad, DecimalPad, PhonePad, EmailAddress, Url]
        .into_iter()
        .enumerate()
    {
        let view = make(keyboard, "00012");
        view.encode(None, &mut out);
        assert_eq!(&out[..2], &[1., 7680. * code as f64 + 5.]);
        make(keyboard, "000123").encode(Some(&view), &mut out);
        assert_eq!(&out[..3], &[3., 1., 6.]);
        if keyboard != Default {
            make(keyboard, "00012")
                .keyboard_type(Default)
                .encode(Some(&view), &mut out);
            assert_eq!(&out[..2], &[1., 5.]);
        }
    }
    identifier_input("001", "番号", "例", |_| true)
        .disable_fullscreen_input()
        .focus_next()
        .keyboard_type(NumberPad)
        .max_length(6)
        .auto_focus(true)
        .on_focus_change(|active| active)
        .encode(None, &mut out);
    assert_eq!(out[1], 7680. + 3840. + 1920. + 960. + 240. + 40. + 7.);
    assert_eq!(out.last(), Some(&6.));
    search_input("", "連絡先", |s| s)
        .keyboard_type(EmailAddress)
        .disabled(true)
        .encode(None, &mut out);
    assert_eq!(out[1], 4. * 7680. + 120. + 240. + 65.);
    let area = text_area("", "メモ", |s| s);
    text_area("", "メモ", |s| s)
        .keyboard_type(PhonePad)
        .encode(Some(&area), &mut out);
    assert!(out.is_empty());
    let label: View<()> = text("金額");
    text("金額")
        .keyboard_type(DecimalPad)
        .encode(Some(&label), &mut out);
    assert!(out.is_empty());
}

#[test]
fn test_ids_preserve_actions_and_leave_unmarked_nodes_unchanged() {
    let plain = button("A", 2);
    let mut out = vec![];
    plain.encode(None, &mut out);
    let original = out.clone();
    let tagged = button("A", 2).test_id(" ok ").map(|n| n + 1);
    tagged.encode(None, &mut out);
    assert_eq!(&out[..5], &[1., 0., 2., 111., 107.]);
    assert_eq!(&out[5..], &original[1..]);
    assert_eq!(tagged.message(1), Some(&3));

    let reset = button("A", 2).test_id("ok").test_id("   ");
    reset.encode(None, &mut out);
    assert_eq!(out, original);
    reset.encode(Some(&tagged), &mut out);
    assert_eq!(out, original);
}

#[test]
fn test_ids_on_inputs_leave_value_patches_and_keyboard_settings_intact() {
    let mut out = vec![];
    let view = |name: &str, value: &str| {
        input(value, "入力", |s| s)
            .keyboard_type(KeyboardType::PhonePad)
            .max_length(6)
            .test_id(name)
    };
    let old = view("a", "001");
    let next = view("a", "0012");
    next.encode(Some(&old), &mut out);
    assert_eq!(out, [3., 1., 4., 48., 48., 49., 50.]);
    let moved = view("b", "0012");
    moved.encode(Some(&next), &mut out);
    assert_eq!(&out[..6], &[1., 0., 1., 98., 26885., 1.]);
    assert_eq!(out.last(), Some(&6.));
}

#[test]
fn test_ids_follow_leaf_patches_and_scroll_pages() {
    let page = |name: &str| {
        col([
            text("A").test_id(name),
            button("+", 1).selected(true).test_id("add"),
        ])
    };
    let mut out = vec![];
    page("📚").encode(Some(&page("title")), &mut out);
    assert_eq!(out, [5., 0., 1., 128218., 3., 2., 0., 0., 16., 1., 65.]);

    let rows = |end| scroll((0..end).map(|i| text(i).test_id(format!("r{i}")))).on_end_reached(1);
    assert!(rows(2).append_rows(&rows(1), 1, &mut out));
    assert!(out.ends_with(&[0., 2., 114., 49., 3., 3., 0., 0., 16., 1., 49.]));
}

#[test]
fn draft_actions_compare_against_the_visible_text() {
    #[derive(Clone)]
    enum Msg {
        Edit(String),
        Save(String),
    }
    let mut app = runtime::<(String, String), Msg, String, _>(
        |s, msg| match msg {
            Msg::Edit(value) => {
                s.0 = value;
                Update::Draft
            }
            Msg::Save(value) => {
                s.1 = value;
                Update::Render
            }
        },
        |s| {
            let save = Msg::Save(s.0.clone());
            scroll([
                input(&s.0, "番号", Msg::Edit).on_submit(save.clone()),
                button("確認", save.clone()),
                text(&s.0),
            ])
            .on_end_reached(save.clone())
            .on_back(save.clone())
            .on_message(move |value| (value == "確認").then(|| save.clone()))
        },
        Some((|s| &s.1, |v| (String::new(), v))),
    );
    app.start();
    for (step, value) in ["0001234", "00012345", "図書館📚", "0012", ""]
        .into_iter()
        .enumerate()
    {
        let len = value.len() as u32;
        app.input(len).copy_from_slice(value.as_bytes());
        app.change(2, len);
        assert_eq!(app.output(), [4.]);
        match step {
            0 => {
                app.event(3, 0, 0., 0.);
                app.event(3, 2, 0., 0.);
            }
            1 => {
                app.event(2, 5, 0., 0.);
            }
            2 => {
                app.event(0, 8, 0., 0.);
            }
            3 => {
                app.event(1, 6, 6., 0.);
            }
            _ => {
                app.input(6).copy_from_slice("確認".as_bytes());
                app.change(0, 6);
            }
        }
        app.store();
        assert_eq!(app.state(), format!("\"{value}\"").as_bytes());
        // 確認文だけを送り、端末が編集中の文字には触れない。
        let mut expected = vec![2., 4.];
        crate::view::encode_string(value, &mut expected);
        assert_eq!(app.output(), expected, "{step}");
    }
}

#[test]
fn button_spacing_can_be_overridden_or_removed() {
    let mut out = Vec::new();
    for (view, inset) in [
        (button("Save note", ()), 8.),
        (button("Save note", ()).padding(0.), 0.),
        (button("Save note", ()).padding(12.), 12.),
        (
            button("Save note", ())
                .padding_horizontal(0.)
                .padding_vertical(0.),
            0.,
        ),
    ] {
        view.encode(None, &mut out);
        assert_eq!(&out[..6], &[1., 4., 1., inset, 0., 16.]);
    }
    let view = button("会員証を追加", ()).padding_vertical(0.);
    view.encode(None, &mut out);
    assert_eq!(&out[2..7], &[1., 8., 0., 16., 0.]);
    let plain = button("会員証を追加", ()).padding(0.);
    plain.encode(Some(&view), &mut out);
    assert_eq!(&out[..6], &[1., 4., 1., 0., 0., 16.]);
}

#[test]
fn keyboard_height_changes_keep_the_pressed_action_when_the_screen_is_unchanged() {
    let mut app = crate::responsive_runtime::<Vec<i32>, _, (), _>(
        |saved, height| saved.push(height),
        |_, window| button("保存", window.keyboard_height as i32),
        None,
    );
    app.event(0, 13, 280., 0.);
    app.start();
    app.event(1, 0, 20., 20.);
    for height in [302., 320., 0.] {
        assert_eq!(app.event(0, 13, height, 0.), 0);
    }
    app.event(1, 2, 20., 20.);
    app.event(1, 2, 20., 20.);
    app.event(1, 0, 20., 20.);
    app.event(1, 2, 20., 20.);
    app.save();
    assert_eq!(app.state(), b"[280,0]");
}

#[test]
fn a_changed_button_or_cancelled_touch_is_not_activated_after_a_keyboard_change() {
    let mut app = crate::responsive_runtime::<u32, _, (), _>(
        |s, ()| *s += 1,
        |_, window| {
            button(
                if window.keyboard_height > 0. {
                    "保存"
                } else {
                    "削除"
                },
                (),
            )
        },
        None,
    );
    app.start();
    app.event(1, 0, 20., 20.);
    assert!(app.event(0, 13, 320., 0.) > 0);
    app.event(1, 2, 20., 20.);
    for (phase, height) in [(3, 270.), (1, 240.)] {
        app.event(1, 0, 20., 20.);
        assert_eq!(app.event(0, 13, height, 0.), 0);
        app.event(1, phase, 40., 20.);
        app.event(1, 2, 20., 20.);
    }
    app.save();
    assert_eq!(app.state(), b"0");
}

#[test]
fn keyboard_closing_and_window_height_keep_the_touch_in_either_order() {
    for hide_first in [false, true] {
        let mut app = crate::responsive_runtime::<Vec<i32>, _, (), _>(
            |seen, height| seen.push(height),
            |_, window| button("保存", window.height as i32),
            None,
        );
        app.event(1000, 10, 400., 864.);
        app.event(0, 13, 280., 0.);
        app.start();
        app.event(1, 0, 20., 20.);
        if hide_first {
            assert_eq!(app.event(0, 13, 0., 0.), 0);
        }
        assert_eq!(app.event(1000, 10, 400., 880.), 0);
        if !hide_first {
            assert_eq!(app.event(0, 13, 0., 0.), 0);
        }
        app.event(1, 2, 20., 20.);
        app.event(1, 2, 20., 20.);
        app.event(1, 0, 20., 20.);
        app.event(1000, 10, 400., 896.);
        app.event(1, 2, 20., 20.);
        app.event(1, 0, 20., 20.);
        app.event(1, 2, 20., 20.);
        app.save();
        assert_eq!(app.state(), b"[864,896]", "hide_first={hide_first}");
    }
}

#[test]
fn keyboard_window_resize_preserves_an_unchanged_action() {
    let mut app = crate::responsive_runtime::<Vec<i32>, _, (), _>(
        |seen, height| seen.push(height),
        |_, window| button("保存", window.height as i32),
        None,
    );
    app.event(1000, 10, 400., 880.);
    app.event(0, 13, 280., 0.);
    app.start();
    app.event(1, 0, 20., 20.);
    assert_eq!(app.event(1000, 10, 400., 864.), 0);
    assert_eq!(app.event(0, 13, 310., 0.), 0);
    app.event(1, 2, 20., 20.);
    app.event(1, 0, 20., 20.);
    app.event(1, 2, 20., 20.);
    app.save();
    assert_eq!(app.state(), b"[880,864]");
}

#[test]
fn resizing_after_keyboard_close_still_cancels_other_changes() {
    for (scale, width, height) in [
        (1000, 400., 850.),
        (1000, 430., 880.),
        (1200, 400., 880.),
        (1000, 400., 960.),
        (1000, 400., 320.),
    ] {
        let mut app = crate::responsive_runtime::<u32, _, (), _>(
            |seen, ()| *seen += 1,
            |_, window| {
                let title = if window.height > 920. {
                    "削除"
                } else {
                    "保存"
                };
                button(title, ())
            },
            None,
        );
        app.event(1000, 10, 400., 864.);
        app.event(0, 13, 280., 0.);
        app.start();
        app.event(1, 0, 20., 20.);
        app.event(0, 13, 0., 0.);
        app.event(1000, 10, 400., 872.);
        app.event(scale, 10, width, height);
        app.event(1, 2, 20., 20.);
        app.save();
        assert_eq!(app.state(), b"0");
    }
}

#[test]
fn keyboard_window_resize_cancels_changed_and_interrupted_actions() {
    let mut app = crate::responsive_runtime::<u32, _, (), _>(
        |saved, ()| *saved += 1,
        |_, window| {
            button(
                if window.height < 500. {
                    "削除"
                } else {
                    "保存"
                },
                (),
            )
        },
        None,
    );
    app.event(1000, 10, 400., 880.);
    app.start();
    app.event(1, 0, 20., 20.);
    app.event(1000, 10, 400., 864.);
    app.event(1, 2, 20., 20.);
    app.event(0, 13, 280., 0.);
    for (scale, width, height) in [
        (1000, 432., 864.),
        (1300, 432., 851.),
        (1300, 432., 481.),
        (1300, 432., 388.),
    ] {
        app.event(1, 0, 20., 20.);
        app.event(scale, 10, width, height);
        app.event(1, 2, 20., 20.);
    }
    for (phase, height) in [(3, 383.), (1, 366.)] {
        app.event(1, 0, 20., 20.);
        app.event(1300, 10, 432., height);
        app.event(1, phase, 40., 20.);
        app.event(1, 2, 20., 20.);
    }
    app.save();
    assert_eq!(app.state(), b"0");
}

#[test]
fn ignored_taps_leave_drafts_out_of_storage() {
    let mut app = runtime(
        |state: &mut String, msg: Option<String>| {
            if let Some(value) = msg {
                *state = value;
                Update::Draft
            } else {
                Update::Render
            }
        },
        |state| col([input(state, "名前", Some), button("保存", None)]),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(2, 3);
    assert_eq!(app.output(), [4.]);
    for (phase, id, x) in [(1, 3, 25.), (3, 3, 0.), (1, 2, 0.)] {
        app.event(3, 0, 0., 0.);
        app.event(id, phase, x, 0.);
        app.event(3, 2, 0., 0.);
        assert_eq!(app.output(), [4.]);
    }
    app.event(3, 0, 0., 0.);
    app.event(3, 2, 11., 0.);
    assert_eq!(app.output(), [4.]);
    // 正常な確定では、画面に差分がなくても保存先と比較する。
    app.event(3, 0, 0., 0.);
    app.event(3, 2, 10., 0.);
    assert!(app.output().is_empty());
    app.store();
    assert_eq!(app.state(), "\"本\"".as_bytes());
}

#[test]
fn events_for_fields_and_lists_without_an_action_skip_storage() {
    let mut app = runtime(
        |state: &mut String, msg| {
            *state = msg;
            Update::Draft
        },
        |state| col([input(state, "名前", |v| v), scroll([text("一覧")])]),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(2, 3);
    for (id, phase) in [(2, 5), (3, 6), (10, 2), (10, 5), (10, 6)] {
        app.event(id, phase, 0., 0.);
        assert_eq!(app.output(), [4.]);
    }
    assert_eq!(app.event(0, 8, 0., 0.), 0);
    assert_eq!(app.event(2, 14, 0., 0.), 0);
}

#[test]
fn stale_input_does_not_commit_the_current_draft() {
    let mut app = runtime(
        |state: &mut String, msg| {
            *state = msg;
            Update::Draft
        },
        |state| input(state, "名前", |name| name),
        Some((|s| s, |s| s)),
    );
    app.start();
    app.input(3).copy_from_slice("本".as_bytes());
    app.change(1, 3);
    app.input(3).copy_from_slice("店".as_bytes());
    app.change(2, 3);
    assert_eq!(app.output(), [4.]);
    app.store();
    assert_eq!(app.state(), "\"本\"".as_bytes());
    // 受け手のいない外部通知は以前どおり無視する。
    app.input(1)[0] = b'x';
    assert_eq!(app.change(0, 1), 0);
}
