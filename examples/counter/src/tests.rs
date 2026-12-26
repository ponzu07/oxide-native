use super::*;

const SUB: u32 = 4;
const ADD: u32 = 5;
const DOWN: u32 = 0;
const MOVE: u32 = 1;
const UP: u32 = 2;
const CANCEL: u32 = 3;

fn output(len: u32) -> Vec<f64> {
    // 同じスレッドで直前の操作の出力だけを読む。
    unsafe { std::slice::from_raw_parts(oxide_output(), len as usize).to_vec() }
}

fn tap(id: u32) -> Vec<f64> {
    assert_eq!(oxide_event(id, DOWN, 9.0, 12.0), 0);
    output(oxide_event(id, UP, 9.0, 12.0))
}

#[test]
fn tap_changes_only_the_number() {
    #[rustfmt::skip]
    let screen = [
        1.,
        1., 1., 24., 0., 16., 2.,
        3., 2., 0., 0., 48., 1., 48.,
        2., 3., 0., 12., 16., 2.,
        4., 4., 0., 0., 16., 1., 45.,
        4., 5., 0., 0., 16., 1., 43.,
    ];
    assert_eq!(output(oxide_start()), screen);
    assert_eq!(tap(ADD), [2., 2., 1., 49.]);
    assert_eq!(tap(SUB), [2., 2., 1., 48.]);
    assert_eq!(tap(SUB), [2., 2., 2., 45., 49.]);
}

#[test]
fn cancelled_or_misdirected_touches_do_not_dispatch() {
    oxide_start();
    for (id, phase, x, y) in [
        (ADD, CANCEL, 0., 0.),
        (ADD, MOVE, 8., 8.),
        (ADD, UP, 0., 11.),
        (SUB, UP, 0., 0.),
        (0, MOVE, 0., 0.),
        (u32::MAX, UP, 0., 0.),
    ] {
        assert_eq!(oxide_event(ADD, DOWN, 0., 0.), 0);
        assert_eq!(oxide_event(id, phase, x, y), 0);
        assert_eq!(oxide_event(ADD, UP, 0., 0.), 0);
    }
    assert!(tap(2).is_empty());
    assert_eq!(oxide_event(ADD, DOWN, 0., 0.), 0);
    assert_eq!(oxide_event(ADD, MOVE, 6., 8.), 0);
    assert_eq!(output(oxide_event(ADD, UP, 0., 0.)), [2., 2., 1., 49.]);
    assert_eq!(oxide_event(ADD, UP, 0., 0.), 0);
}

#[test]
fn reload_restores_the_number_and_cancels_the_press() {
    let mut screen = output(oxide_start());
    tap(ADD);
    let len = oxide_save();
    // 出力領域と入力領域を同時に参照しないよう、保存内容を一度コピーする。
    let saved = unsafe { std::slice::from_raw_parts(oxide_state(), len as usize).to_vec() };
    assert_eq!(saved, br#"{"count":1}"#);

    oxide_start();
    oxide_event(ADD, DOWN, 0., 0.);
    unsafe { oxide_input(len).copy_from_nonoverlapping(saved.as_ptr(), saved.len()) };
    screen[13] = 49.;
    assert_eq!(output(oxide_restore(len)), screen);
    assert_eq!(oxide_event(ADD, UP, 0., 0.), 0);
    assert_eq!(tap(ADD), [2., 2., 1., 50.]);
}
