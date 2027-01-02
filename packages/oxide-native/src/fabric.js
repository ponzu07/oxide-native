'use strict';

const {DOWN, MOVE, UP, CANCEL, CHANGE, SUBMIT, END_REACHED, FOCUS, SKIP_STORE, APPEND_ROWS, KEEP_PRESS, reader} = require('./protocol');

// Fabricの偶数タグを使い、開発用の画面が使う小さい番号を避ける。
let nextTag = 1000000;

const phases = {topTouchStart: DOWN, topTouchMove: MOVE, topTouchEnd: UP, topTouchCancel: CANCEL};
const center = {alignItems: 'center', justifyContent: 'center'};
const alignments = ['center', 'flex-start', 'stretch'];
const INPUT = 5;
const IDENTIFIER = 7;
const ACCESSIBLE_BUTTON = 8;
const NAMED_INPUT = 9;
const TEXT_AREA = 60;
const PARAGRAPH = 61;
const KEYED_COLUMN = 62;
const KEYED_ROW = 63;
const IMAGE = 64;
const SEARCH = 65;
const LIMITED_BUTTON = 66;
const SINGLE_TEXT = 67;
const SINGLE_BUTTON = 68;
const NAMED_TEXT = 69;
const KEYBOARD_STEP = 7680;
const keyboards = [null, 'number-pad', 'decimal-pad', 'phone-pad', 'email-address', 'url'];
const pads = new Set(['number-pad', 'decimal-pad', 'phone-pad']);
const LIMITED_INPUT = 3840;
const AUTO_FOCUS = 1920;
const FOCUS_INPUT = 960;
const AXIS_PADDING = 480;
const INLINE_INPUT = 240;
const DISABLED_INPUT = 120;

function linear(byte) {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(red, green, blue) {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

function brightness(rgb) {
  return luminance((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255) + 0.05;
}

function contrast(rgb, background) {
  const ink = brightness(rgb);
  return Math.max(ink, background) / Math.min(ink, background);
}

function readableColor(dark, light) {
  const minLight = brightness(dark) * 4.5;
  const maxDark = brightness(light) / 4.5;
  return background => {
    if (background >= minLight) return dark | 0;
    if (background <= maxDark) return light | 0;
    // 中間色の背景では白か黒で4.5以上のコントラスト比を保つ。
    return background >= 4.5 * 0.05 ? 0xff000000 | 0 : -1;
  };
}

const inputInk = readableColor(0xff192637, 0xfff1f5fa);
const disabledInk = readableColor(0xff48586c, 0xffc7d4e3);
const inputHint = readableColor(0xff5d6d7f, 0xffafbfce);

function fieldBrightness(parent, color) {
  // 入力欄が透けているときは、親の背景色も重ねて明るさを求める。
  let red = 0, green = 0, blue = 0, remaining = 1;
  for (;;) {
    const alpha = (color >>> 24) / 255;
    red += remaining * alpha * ((color >> 16) & 255);
    green += remaining * alpha * ((color >> 8) & 255);
    blue += remaining * alpha * (color & 255);
    if (alpha === 1 || !parent) break;
    remaining *= 1 - alpha;
    color = parent.props.backgroundColor;
    parent = parent.parent;
  }
  return luminance(Math.round(red), Math.round(green), Math.round(blue)) + 0.05;
}

// 画面を組み直しても画像が同じなら、配列ごと再利用して端末への再送を省く。
function imageSources(source, previous) {
  if (previous) {
    const [old] = previous;
    const keys = Object.keys(source);
    if (keys.length === Object.keys(old).length &&
        keys.every(k => Object.hasOwn(old, k) && old[k] === source[k])) return previous;
  }
  return [{...source}];
}

function isInput(kind) {
  return kind === INPUT || kind === IDENTIFIER || kind === NAMED_INPUT || kind === TEXT_AREA || kind === SEARCH;
}

function uniqueValues(fields) {
  const values = new Map();
  for (const field of fields) values.set(field.value, values.has(field.value) ? null : field);
  return values;
}

function keyedGroup(item) {
  return (item.kind === 1 || item.kind === 2) && item.key !== undefined;
}

// 行の配置や入力先を戻す処理が画面に届くまで、待ち時間を数えない。
function afterFrame(wait, check) {
  const start = () => setTimeout(check, wait);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(start);
  else start();
}

// 行が別の行を追い越すと、端末が編集中の欄を一度取り外すことがある。
function movedForward(field) {
  for (let group = field.parent; group; group = group.parent) {
    if (!keyedGroup(group)) continue;
    const {previous, children} = group.parent;
    const before = previous.indexOf(group);
    if (before < 1) continue;
    const later = new Set(children.slice(children.indexOf(group) + 1));
    if (previous.slice(0, before).some(item => later.has(item))) return true;
  }
  return false;
}

function matchFields(old, next) {
  // キーのある行をまたいで同じ名前や同じ値の入力欄を引き継がない。
  const scopes = new Map();
  function scope({parent}) {
    while (parent && !keyedGroup(parent)) parent = parent.parent;
    if (parent?.replaces) parent = parent.replaces;
    if (!scopes.has(parent)) scopes.set(parent, {before: [], after: []});
    return scopes.get(parent);
  }
  for (const field of old) scope(field).before.push(field);
  for (const field of next) scope(field).after.push(field);
  for (const {before, after} of scopes.values()) matchGroup(before, after);
}

function matchGroup(old, next) {
  if (!old.length) return;
  // 単独の欄は「追加」から「編集」など、案内文が変わっても使い続ける。
  if (old.length === 1 && next.length === 1 && old[0].kind === INPUT && next[0].kind === INPUT) {
    next[0].previous = old[0];
    return;
  }
  const groups = new Map();
  function group({kind, props}) {
    // 名前付きの欄は入力例が変わっても読み上げ名で追跡する。
    const key = kind + ':' + (kind === INPUT ? props.placeholder : props.accessibilityLabel);
    if (!groups.has(key)) groups.set(key, {before: [], after: []});
    return groups.get(key);
  }
  for (const field of old) group(field).before.push(field);
  for (const field of next) group(field).after.push(field);
  for (const {before, after} of groups.values()) {
    if (!before.length || !after.length) continue;
    if (before.length === after.length) {
      for (let i = 0; i < before.length; i++) after[i].previous = before[i];
    } else {
      // 同じ案内文の欄が増減したら、前後で値が一意に一致するものだけ引き継ぐ。
      const previous = uniqueValues(before);
      for (const [value, field] of uniqueValues(after)) {
        if (field) field.previous = previous.get(value);
      }
    }
  }
}

function readStyle(input, extended, split) {
  const horizontal = input.number();
  const gap = input.number();
  const fontSize = input.number();
  const padding = split
    ? {paddingHorizontal: horizontal, paddingVertical: input.number()}
    : {padding: horizontal};
  const grow = extended && input.number();
  const align = extended ? input.number() : 0;
  const color = extended ? input.number() : -1;
  const background = extended ? input.number() : -1;
  const radius = extended ? input.number() : -1;
  const strike = extended && input.number();
  const bold = extended && input.number();
  const layout = {};
  const label = {fontSize};
  if (grow) layout.flex = 1;
  if (background !== -1) layout.backgroundColor = background | 0;
  if (radius !== -1) layout.borderRadius = radius;
  if (color !== -1) label.color = color | 0;
  if (strike) label.textDecorationLine = 'line-through';
  if (bold) label.fontWeight = 'bold';
  return {padding, gap, layout, label, align};
}

function readHeader(input) {
  // 決定キーと末尾へのスクロールは、操作を登録した要素だけが通知する。
  // 0から59までは従来の種類と装飾、決定キーの組み合わせ。
  let tagWithKeyboard = input.number();
  let testID;
  if (tagWithKeyboard === 0) {
    testID = input.string();
    tagWithKeyboard = input.number();
    if (!testID || !tagWithKeyboard) throw new Error('Invalid oxide-native test ID');
  }
  const keyboard = Math.floor(tagWithKeyboard / KEYBOARD_STEP);
  const encodedTag = tagWithKeyboard - keyboard * KEYBOARD_STEP;
  const limited = encodedTag >= LIMITED_INPUT;
  const tagWithAutoFocus = limited ? encodedTag - LIMITED_INPUT : encodedTag;
  const autoFocus = tagWithAutoFocus >= AUTO_FOCUS;
  const tagWithFocus = autoFocus ? tagWithAutoFocus - AUTO_FOCUS : tagWithAutoFocus;
  const watchFocus = tagWithFocus >= FOCUS_INPUT;
  const type = watchFocus ? tagWithFocus - FOCUS_INPUT : tagWithFocus;
  const split = type >= AXIS_PADDING;
  const value = split ? type - AXIS_PADDING : type;
  const inline = value >= INLINE_INPUT;
  const raw = inline ? value - INLINE_INPUT : value;
  const disabled = raw >= DISABLED_INPUT;
  const tag = disabled ? raw - DISABLED_INPUT : raw;
  const base = tag >= TEXT_AREA ? TEXT_AREA : 0;
  const encoded = tag - base;
  const advance = encoded >= 40;
  const action = !advance && encoded >= 20;
  const code = advance ? encoded - 40 : action ? encoded - 20 : encoded;
  const extended = code >= 10;
  const kind = base + (extended ? code - 10 : code);
  const invalidAction = (advance || (action && kind !== 6)) && !isInput(kind);
  const invalidDisabled = disabled && (advance || action || !isInput(kind));
  const invalidKeyboard = keyboard < 0 || keyboard >= keyboards.length ||
    (keyboard !== 0 && (kind === TEXT_AREA || !isInput(kind)));
  if (invalidKeyboard || invalidAction || invalidDisabled || ((inline || limited) && !isInput(kind)) ||
      ((watchFocus || autoFocus) && (disabled || !isInput(kind)))) throw new Error('Unknown oxide-native view');
  const id = input.number();
  const style = readStyle(input, extended, split);
  if (testID) style.layout.testID = testID;
  if (id === 1) {
    // 中央に寄せた列では子を伸ばしても、入力欄の幅が短い入力例に縮む。
    const wideColumn = (kind === 1 || kind === KEYED_COLUMN) && style.align === 2;
    if (style.layout.flex || kind === 6 || wideColumn) style.layout.alignSelf = 'stretch';
  }
  return {kind, id, action, inline, advance, disabled, extended, style, watchFocus, autoFocus, limited, keyboardType: keyboards[keyboard]};
}

function createRenderer(dispatch, fabric = globalThis.nativeFabricUIManager, platform = 'android', resolveImage) {
  if (!fabric) throw new Error('Fabric is unavailable. Run the app on Android or iOS.');

  const ios = platform === 'ios';
  // Android版Expo Goでは、回転後にステータスバーの余白が0になることがある。
  const insets = !ios && typeof __DEV__ !== 'undefined' && __DEV__ &&
    require('react-native').UIManager?.hasViewManagerConfig?.('RNCSafeAreaView');
  let tree;
  let backup;
  let pointer = null;
  let maxHeight = null;
  let focused;
  let reported;
  let moving;
  let restoring;
  let paste;

  // Fabricから現在の画面上の位置を取得する。表示前や取り外した欄では移動しない。
  function bounds(item) {
    let box;
    fabric.measure(item.node, (_x, _y, _width, height, _left, top) => {
      if (height > 0 && Number.isFinite(top + height)) box = {top, height, bottom: top + height};
    });
    return box;
  }

  function revealField() {
    const field = focused;
    if (!ios || !field || !fabric.measure) return;
    let list = field.parent;
    while (list && list.kind !== 6) list = list.parent;
    if (!list) return;
    afterFrame(0, () => {
      if (focused !== field || tree.inputs.get(field.id) !== field) return;
      const box = bounds(field);
      const area = bounds(list);
      if (!box || !area || (box.top >= area.top && box.bottom <= area.bottom)) return;
      if (box.top <= area.top && box.bottom >= area.bottom) return;
      const content = bounds(list.children[0]);
      if (!content || content.height <= area.height) return;
      const start = box.top < area.top ? box.top : box.bottom - area.height;
      const y = Math.max(0, Math.min(start - content.top, content.height - area.height));
      fabric.dispatchCommand(list.node, 'scrollTo', [0, y, false]);
    });
  }

  function reportFocus() {
    if (reported === focused) return;
    const previous = reported;
    const next = reported = focused;
    if (previous?.props.onBlur && tree.inputs.get(previous.id) === previous) {
      dispatch(previous.id, FOCUS, 0, 0);
    }
    // 前の欄を離れたときの処理で、移動先が消えることがある。
    if (next?.props.onFocus && next === focused && tree.inputs.get(next.id) === next) {
      dispatch(next.id, FOCUS, 1, 0);
    }
  }

  // Androidでは編集中の欄を外すと、元の欄に戻る前に隣の欄が選ばれることがある。
  function waitForFocus(field) {
    const turn = restoring = {field};
    afterFrame(1000, () => {
      if (restoring !== turn) return;
      restoring = undefined;
      reportFocus();
    });
  }

  function onEvent(target, type, event) {
    if (type === 'topTouchStart') {
      paste = undefined;
      moving = undefined;
      if (restoring) {
        restoring = undefined;
        reportFocus();
      }
    }
    if (type === 'topScroll') {
      if (!tree.scrolls.has(target)) return;
      const offset = event.contentOffset?.y;
      const content = event.contentSize?.height;
      const height = event.layoutMeasurement?.height;
      if (![offset, content, height].every(Number.isFinite) || height <= 0) return;
      if (offset <= 0 || content <= height || content - offset > 2 * height) {
        target.endHeight = undefined;
      } else if (target.endHeight !== content) {
        // 同じ位置で届く慣性スクロールの通知をまとめる。
        target.endHeight = content;
        dispatch(target.id, END_REACHED, APPEND_ROWS, 0);
      }
      return;
    }
    if (target && tree.inputs.get(target.id) === target) {
      if (type === 'topLayout' && target.waitForLayout) {
        target.waitForLayout = false;
        fabric.setNativeProps(target.node, {scrollEnabled: true, onLayout: false});
        return;
      }
      if (!target.props.editable) return;
      if (ios && type === 'topSelectionChange') {
        if (paste?.field !== target) return;
        const {start, end, seen} = paste;
        const position = event.selection?.start;
        if (target.limit && target === focused && target.eventCount === event.eventCount &&
            event.text === target.value && position === event.selection?.end) {
          if (!seen && position === end) {
            paste.seen = true;
            return;
          }
          // 上限で切れた貼り付けの直後に、iOSが挿入前の位置を再通知することがある。
          if (seen && position === start) {
            fabric.dispatchCommand(target.node, 'setTextAndSelection', [event.eventCount, null, end, end]);
          }
        }
        paste = undefined;
        return;
      }
      if (ios && type === 'topKeyPress') {
        target.keyAt = event.eventCount;
        paste = undefined;
        return;
      }
      if (type === 'topFocus') {
        focused = target;
        moving = undefined;
        revealField();
        if (restoring && restoring.field !== target) return;
        restoring = undefined;
        reportFocus();
        return;
      }
      if (type === 'topBlur') {
        if (target !== focused) return;
        paste = undefined;
        focused = undefined;
        if (moving) {
          // 並べ替え中に一時的に入力先が外れても、同じ欄に戻れば通知しない。
          moving = undefined;
          waitForFocus(target);
          if (!ios) fabric.dispatchCommand(target.node, 'focus', []);
        } else if (!restoring) {
          reportFocus();
        }
        return;
      }
      if (!ios && type === 'topTouchEnd') {
        moving = undefined;
        fabric.dispatchCommand(target.node, 'focus', []);
        return;
      }
      const submit = type === 'topSubmitEditing' && target.props.onSubmitEditing;
      if (!submit && type !== 'topChange') return;
      moving = undefined;
      if (typeof event.text !== 'string' || event.eventCount < target.eventCount) return;
      const next = target.next;
      if (event.eventCount > target.eventCount) {
        paste = undefined;
        if (ios && target.limit && !submit && target === focused && target.keyAt !== target.eventCount) {
          const end = event.selection?.end;
          const start = end - (event.text.length - target.value.length);
          if (start >= 0 && start < end && end <= event.text.length && end === event.selection?.start &&
              target.value.slice(0, start) === event.text.slice(0, start) &&
              target.value.slice(start) === event.text.slice(end)) {
            const turn = paste = {field: target, start, end, seen: false};
            afterFrame(0, () => { if (paste === turn) paste = undefined; });
          }
        }
        target.eventCount = event.eventCount;
        if (!submit || event.text !== target.value) {
          target.value = event.text;
          dispatch(target.id, CHANGE, event.text);
          // Rustが入力を整形しても、端末が整形前の文字で決定を通知することがある。
          target.unformatted = target.props.onSubmitEditing && target.value !== event.text ? event.text : undefined;
          if ((ios || target.limit) && tree.inputs.get(target.id) === target) {
            const patch = {};
            const changed = updateLimit(target, patch);
            if ((ios && updateInputLabel(target, patch)) || changed) {
              target.node = fabric.cloneNodeWithNewProps(target.node, patch);
              rebuildPath(target.parent);
              fabric.completeRoot(tree.rootTag, [tree.root.node]);
            }
          }
        }
      }
      // Androidの決定通知には編集番号がない。編集後に戻した下書きへ古い決定を適用しない。
      if (submit && (event.text === target.value || event.text === target.unformatted) &&
          tree.inputs.get(target.id) === target && target.props.onSubmitEditing) {
        target.unformatted = undefined;
        // 最後の文字で画面が切り替わったら、新しい入力先には移動しない。
        if (next !== target.next) return;
        if (next) fabric.dispatchCommand(next.node, 'focus', []);
        else dispatch(target.id, SUBMIT, 0, 0);
      }
      return;
    }
    if (!target || tree.buttons.get(target.id) !== target || target.props.accessibilityState.disabled) return;
    const {id, node} = target;
    // キーボードや読み上げ操作では、タッチを伴わない通知を1回のタップにする。
    const activate = ios
      ? type === 'topAccessibilityTap'
      : type === 'topClick' && !('pointerType' in event);
    if (activate && pointer === null) {
      dispatch(id, DOWN, 0, 0);
      dispatch(id, UP, 0, 0);
      return;
    }
    const phase = phases[type];
    if (phase === undefined) return;
    // iOSの同時タッチは別のボタンに触れた指もまとめて届く。
    const touch = ios && event.changedTouches?.length > 1
      ? event.changedTouches.find(t => t.target === target.tag && (phase === DOWN || pointer?.identifier === t.identifier))
      : event;
    if (!touch) return;
    if (phase === DOWN) {
      if (pointer) {
        // 端末が終了通知を送らずに指の番号を再利用することがある。別の指の同時タッチは無視する。
        const active = event.touches;
        if (!active?.some(t => t.identifier === touch.identifier) ||
            (pointer.identifier !== touch.identifier && active.some(t => t.identifier === pointer.identifier)) ||
            touch.timestamp <= pointer.timestamp) return;
        if (!ios) fabric.dispatchCommand(pointer.target.node, 'setPressed', [false]);
        dispatch(pointer.target.id, CANCEL, 0, 0);
      }
      pointer = {target, identifier: touch.identifier, timestamp: touch.timestamp};
    } else if (pointer?.target !== target || pointer.identifier !== touch.identifier ||
               touch.timestamp < pointer.timestamp) {
      return;
    }

    if (phase === UP || phase === CANCEL) pointer = null;
    if (!ios) {
      if (phase === DOWN || phase === MOVE) fabric.dispatchCommand(node, 'hotspotUpdate', [touch.locationX, touch.locationY]);
      if (phase !== MOVE) fabric.dispatchCommand(node, 'setPressed', [phase === DOWN]);
    }
    dispatch(id, phase, touch.pageX, touch.pageY);
  }

  function rebuildPath(parent) {
    for (let p = parent; p; p = p.parent) {
      p.node = fabric.cloneNodeWithNewChildren(p.node, p.children.map(child => child.node));
    }
  }

  // iOSのUITextViewは空の間だけ入力例を読み上げ名に加える。
  // 欄の照合には元の名前を使い、端末に渡す名前だけを調整する。
  function updateInputLabel(item, patch) {
    const {accessibilityLabel, placeholder} = item.props;
    const label = !item.value && accessibilityLabel === placeholder ? null : accessibilityLabel;
    if (item.nativeLabel === label) return false;
    item.nativeLabel = label;
    patch.accessibilityLabel = label;
    return true;
  }

  // 既存の値が上限より長い場合も削除できるようにし、短くなるたびに上限を戻す。
  function updateLimit(item, patch) {
    if (!item.limit) return false;
    const next = Math.max(item.limit, item.value.length);
    if (next === item.props.maxLength) return false;
    patch.maxLength = item.props.maxLength = next;
    return true;
  }

  function setValue(item, text) {
    // 変換中の文字を書き戻すと、変換やカーソル位置が失われる。
    if (item.value === text) return false;
    item.unformatted = undefined;
    item.value = text;
    const props = {text, mostRecentEventCount: item.eventCount};
    updateLimit(item, props);
    if (ios) updateInputLabel(item, props);
    item.node = fabric.cloneNodeWithNewProps(item.node, props);
    fabric.dispatchCommand(item.node, 'setTextAndSelection', [
      item.eventCount, text, text.length, text.length,
    ]);
    return true;
  }

  function setProps(item, props) {
    const diff = {};
    for (const key in props) {
      if (props[key] !== item.props[key]) diff[key] = props[key];
    }
    for (const key in item.props) {
      if (!(key in props)) diff[key] = null;
    }
    item.props = props;
    if (ios && isInput(item.kind)) {
      delete diff.accessibilityLabel;
      updateInputLabel(item, diff);
      // iOSは文字色だけ変えると入力済みの文字に古い色が残る。新しい編集があれば端末側で破棄する。
      if ('color' in diff && item.eventCount > 0) {
        diff.text = item.value;
        diff.mostRecentEventCount = item.eventCount;
      }
    }
    if (Object.keys(diff).length) item.node = fabric.cloneNodeWithNewProps(item.node, diff);
  }

  function readLeaf(input, {id, kind, extended, style}, parent) {
    const {padding, layout, label, align} = style;
    const isText = kind === 3 || kind === PARAGRAPH || kind === SINGLE_TEXT || kind === NAMED_TEXT;
    const described = kind === ACCESSIBLE_BUTTON || kind === LIMITED_BUTTON || kind === SINGLE_BUTTON;
    if (!isText && kind !== 4 && !described) throw new Error('Unknown oxide-native view');
    const text = input.string();
    let button;
    let buttonKind;
    if (!isText) {
      const name = described ? input.string() || text : text;
      const checked = described ? input.number() : -1;
      const selected = described ? input.number() : -1;
      const disabled = described && !!input.number();
      const state = {selected: selected === 1, disabled};
      if (checked !== -1) state.checked = !!checked;
      // 一覧が入れ替わっても同じ位置と名前の絞り込みにはフォーカスを残す。
      else if (selected !== -1) buttonKind = 'selection';
      button = {
        ...center,
        accessible: true,
        accessibilityRole: checked === -1 ? 'button' : 'checkbox',
        accessibilityLabel: name,
        // Androidではnullに戻すと読み上げ側に以前の無効状態や選択が残る。
        accessibilityState: state,
        ...(ios && {pointerEvents: 'box-only'}),
        minWidth: extended ? 44 : 64,
        minHeight: 48,
        ...padding,
        borderRadius: 24,
        overflow: 'hidden',
        backgroundColor: 0xff1759be | 0,
        ...(disabled ? {} : ios ? {onAccessibilityTap: true} : {
          focusable: true,
          nativeForegroundAndroid: {
            type: 'RippleAndroid',
            color: 0x40000000 | ((label.color ?? -1) & 0xffffff),
            borderless: false,
          },
        }),
        ...layout,
      };
    }
    const paragraph = {
      ...(ios && {accessible: !button}),
      // Androidで親をbox-onlyにするとTalkBackが指の位置を拾えない。文字だけタッチの対象から外す。
      ...(!ios && button && {disabled: true}),
      ...(button ? {padding: 0} : padding),
      color: button ? -1 : 0xff192637 | 0,
      textAlign: align === 1 ? 'left' : 'center',
      ...(!button && layout),
      ...label,
    };
    if (button?.accessibilityState.disabled) {
      // 文字まで半透明にすると、無効なボタンの名前が読みにくくなる。
      const fill = button.backgroundColor;
      const alpha = Math.round((fill >>> 24) * 0.28);
      button.backgroundColor = (alpha << 24) | (fill & 0xffffff);
      const surface = parent ?? tree.buttons.get(id)?.parent;
      const background = fieldBrightness(surface, button.backgroundColor);
      const ink = label.color;
      if ((ink >>> 24) !== 255 || contrast(ink, background) < 4.5) {
        paragraph.color = disabledInk(background);
      }
    }
    if (kind === NAMED_TEXT) {
      paragraph.accessible = true;
      paragraph.accessibilityLabel = input.string();
      kind = input.number() ? SINGLE_TEXT : PARAGRAPH;
    }
    if (kind === PARAGRAPH || kind === SINGLE_TEXT) {
      const flags = input.number();
      // Androidで読み上げ名を外しても、コピーできる本文や見出しにフォーカスを移せるようにする。
      if (flags) paragraph.accessible = true;
      if (flags & 1) paragraph.selectable = true;
      if (flags & 2) paragraph.accessibilityRole = 'header';
    }
    if (kind === SINGLE_TEXT || kind === SINGLE_BUTTON) {
      const position = input.number();
      if (position !== 1 && position !== 2) throw new Error('Unknown oxide-native ellipsis');
      paragraph.numberOfLines = 1;
      paragraph.ellipsizeMode = position === 1 ? 'head' : 'middle';
    } else if (kind === PARAGRAPH || kind === LIMITED_BUTTON) {
      const lines = input.number();
      if (lines) Object.assign(paragraph, {numberOfLines: lines, ellipsizeMode: 'tail'});
    }
    return {button, buttonKind, paragraph, text};
  }

  function build(rootTag, input, append, themed) {
    let duplicates;
    let displaced;
    let editableCount = 0;
    let requested;
    let refocus;
    const {texts, buttons, scrolls, inputs} = append ? tree : {
      texts: new Map(), buttons: new Map(), scrolls: new Set(), inputs: new Map(),
    };

    function keepEditing(parent, group) {
      for (let item = focused?.parent; item; item = item.parent) {
        if (item !== group) continue;
        // Fabricは前に移る行を一度取り外す。追い越した行だけを作り直し、入力欄を残す。
        for (const sibling of parent.previous) {
          if (sibling === group) break;
          if (keyedGroup(sibling) && !sibling.previous) (displaced ??= new Set()).add(sibling);
        }
        return;
      }
    }

    function previousChild(parent, kind, key) {
      if (!parent) return tree?.root;
      if (!parent.previous || !kind) return;
      if (kind === 6) {
        return parent.previous.find((item) => item.kind === kind && item.key === key && !item.previous);
      }
      // 案内文が増減しても、その下の行や列にある入力欄を作り直さない。
      if (kind === 1 || kind === 2) {
        if (key !== undefined) {
          if (!parent.keyed) {
            parent.keyed = new Map();
            for (const child of parent.previous) {
              if (!keyedGroup(child)) continue;
              // 同じキーが複数あった場合はどの行も引き継がない。
              parent.keyed.set(child.key, parent.keyed.has(child.key) ? null : child);
            }
          }
          const previous = parent.keyed.get(key);
          if (previous?.previous) {
            // 変更後の行にも重複があれば、最初の行を含めて入力欄を作り直す。
            (duplicates ??= new Set()).add(previous);
            return;
          }
          if (previous?.kind !== kind) parent.keyed.delete(key);
          else if (ios) keepEditing(parent, previous);
          return previous;
        }
        while (parent.nextGroup < parent.previous.length) {
          const child = parent.previous[parent.nextGroup++];
          if ((child.kind === 1 || child.kind === 2) && child.key === undefined) return child;
        }
        return;
      }
      return parent.previous[parent.children.length];
    }

    function create(parent, name, props, kind, key, previous, value) {
      const limit = props.maxLength;
      if (limit) props.maxLength = Math.max(limit, value.length);
      let item;
      if (kind && previous?.kind === kind && previous.key === key) {
        item = previous;
        backup?.set(item, {...item});
        item.previous = item.children;
        item.children = [];
        item.nextGroup = 0;
        setProps(item, props);
        if (isInput(kind)) {
          item.limit = limit;
          setValue(item, value);
        }
      } else {
        // Fabric側はイベントの宛先を弱参照で持つ。表示中はJS側で保持する。
        item = {kind, key, tag: nextTag, parent, children: [], props};
        let initial = props;
        if (isInput(kind)) {
          item.value = value;
          item.limit = limit;
          item.eventCount = 0;
          initial = {...props, text: value, mostRecentEventCount: 0};
          if (ios) updateInputLabel(item, initial);
          // iOSで高さが決まる前に長文をスクロールすると、先頭行の上端が欠ける。
          if (ios && kind === TEXT_AREA && value && fabric.setNativeProps) {
            initial.scrollEnabled = false;
            initial.onLayout = true;
            item.waitForLayout = true;
          }
        }
        item.node = fabric.createNode(nextTag, name, rootTag, initial, item);
        nextTag += 2;
      }
      return item;
    }

    function add(parent, name, props, kind, key) {
      const previous = previousChild(parent, kind, key);
      const replace = previous && (parent?.replaces || displaced?.has(previous));
      const item = create(parent, name, props, kind, key, replace ? undefined : previous);
      // 端末側の行を作り直しても、初期選択を指定したままの欄を新規と扱わない。
      if (replace && previous.kind === kind && previous.key === key) {
        item.replaces = previous;
        item.previous = previous.children;
        item.nextGroup = 0;
        if (keyedGroup(item)) parent.keyed.set(key, item);
      }
      if (parent) parent.children.push(item);
      return item;
    }

    function resetKeyboard(old, props) {
      // Androidは切り替え前の小数点やメールの設定が残る。
      if (!ios) return old.keyboardType !== props.keyboardType;
      // iPhoneの数字キー上のボタンは初回の「次へ」や「完了」のまま残る。
      return old.returnKeyType !== props.returnKeyType && pads.has(old.keyboardType) && pads.has(props.keyboardType);
    }

    function attachFields() {
      // 行ごとに1欄だけのフォームでも、行の削除を入力先の変更と取り違えない。
      if (tree?.inputs.size) matchFields(tree.inputs.values(), inputs.values());
      let link;
      let remaining = editableCount;
      for (const [id, {parent, index, kind, props, value, previous, advance, autoFocus}] of inputs) {
        const hasNext = props.editable && --remaining > 0 && advance;
        if (hasNext) {
          Object.assign(props, {onSubmitEditing: true, returnKeyType: 'next', submitBehavior: 'submit'});
        } else if (advance && kind === TEXT_AREA) {
          Object.assign(props, {returnKeyType: 'done', submitBehavior: 'blurAndSubmit'});
        }
        const name = ios ? 'RCTMultilineTextInputView' : 'AndroidTextInput';
        // Fabricのノードは別の親に移さない。
        // 無効にする前の欄から遅れて届いた入力を無視する。
        let kept = previous?.parent === parent && previous.props.editable === props.editable ? previous : undefined;
        if (kept && duplicates) {
          for (let group = parent; group; group = group.parent) {
            if (duplicates.has(group)) kept = undefined;
          }
        }
        // 表示時は端末に任せ、既存の欄へ切り替えるときは画面を更新してから選ぶ。
        const select = autoFocus && !requested &&
          (!previous?.autoFocus || (!kept && previous === focused));
        const replace = kept && resetKeyboard(kept.props, props);
        if (replace) kept = undefined;
        if (select && !kept) props.autoFocus = true;
        const field = create(parent, name, props, kind, undefined, kept, value);
        if (select) requested = field;
        if (replace && previous === focused) refocus = field;
        if (replace && previous === reported) reported = field;
        field.autoFocus = autoFocus;
        field.id = id;
        field.next = undefined;
        if (props.editable) {
          if (link) link.next = field;
          link = hasNext ? field : undefined;
        }
        parent.children[index] = field;
        inputs.set(id, field);
      }
    }

    function assemble(item) {
      const children = item.children.map(assemble);
      if (!item.previous || item.replaces) {
        for (const child of children) fabric.appendChild(item.node, child);
      } else if (children.length || item.previous.length) {
        item.node = fabric.cloneNodeWithNewChildren(item.node, children);
      }
      if (item.previous) {
        delete item.previous;
        delete item.keyed;
        if (item.replaces) delete item.replaces;
      }
      return item.node;
    }

    function readView(parent, header = readHeader(input)) {
      const {id, action, style} = header;
      const keyed = header.kind === KEYED_COLUMN || header.kind === KEYED_ROW;
      const kind = keyed ? (header.kind === KEYED_COLUMN ? 1 : 2) : header.kind;
      const {padding, gap, layout, label, align} = style;
      if (kind === 1 || kind === 2 || kind === 6) {
        const scroll = kind === 6;
        if (scroll) {
          parent = add(parent, 'RCTScrollView', {
            flexGrow: 1,
            flexShrink: 1,
            overflow: 'scroll',
            ...(ios && {keyboardDismissMode: 'on-drag'}),
            // 短い間隔で次の末尾へ移動しても通知を落とさない。同じ高さの通知は受信時にまとめる。
            ...(action && {onScroll: true, scrollEventThrottle: 16}),
            ...layout,
          }, kind, input.number());
          if (action) {
            parent.id = id;
            scrolls.add(parent);
          } else {
            parent.endHeight = undefined;
          }
        }
        // Androidのスクロール領域は、すべての行を包む子ビューを1つ必要とする。
        const group = add(parent, scroll && ios ? 'RCTScrollContentView' : 'RCTView', {
          ...(scroll ? {collapsable: false} : layout),
          flexDirection: kind === 2 ? 'row' : 'column',
          alignItems: alignments[align],
          gap,
          ...padding,
        }, scroll ? 'content' : kind, keyed ? input.number() : undefined);
        const count = input.number();
        for (let i = 0; i < count; i++) readView(group);
        return;
      }
      if (kind === IMAGE) {
        const width = input.number();
        const height = input.number();
        const key = input.string();
        const source = resolveImage?.(key);
        const name = input.string();
        const props = {
          ...layout, width, height, ...padding,
          accessible: !!name,
          ...(name && {accessibilityLabel: name, accessibilityRole: 'image'}),
        };
        // 見つからない画像も同じ寸法の空の枠にして、代替テキストを残す。
        if (typeof source?.uri === 'string' && source.uri) {
          const previous = previousChild(parent, IMAGE, source.uri);
          const sources = imageSources(source, previous?.kind === IMAGE && previous.props.source);
          add(parent, 'RCTImageView', {
            ...props, source: sources, resizeMode: 'contain', fadeDuration: 0,
          }, IMAGE, source.uri);
        } else {
          add(parent, 'RCTView', props, IMAGE);
        }
        return;
      }
      if (isInput(kind)) {
        const submit = action;
        const value = input.string();
        const placeholder = input.string();
        const identifier = kind === IDENTIFIER;
        // Androidのurl指定では文字入力の種別が欠ける。自動訂正を切った文字入力を使う。
        const keyboardType = !ios && header.keyboardType === 'url' ? 'default' :
          header.keyboardType ?? (ios && identifier ? 'numbers-and-punctuation' : undefined);
        const area = kind === TEXT_AREA;
        const search = kind === SEARCH;
        const accessibilityLabel = kind === INPUT ? placeholder : input.string();
        const maxLength = header.limited ? input.number() : 0;
        if (header.limited && (!Number.isInteger(maxLength) || maxLength < 1 || maxLength > 65535)) {
          throw new Error('Invalid oxide-native input length');
        }
        const background = fieldBrightness(parent, layout.backgroundColor);
        const props = {
          placeholder,
          ...(maxLength && {maxLength}),
          placeholderTextColor: inputHint(background),
          ...(!ios && {underlineColorAndroid: 0, focusable: !header.disabled}),
          ...(!ios && header.inline && {disableFullscreenUI: true}),
          ...((ios || kind !== INPUT) && {accessibilityLabel}),
          ...((ios || identifier || search || keyboardType) && {autoCapitalize: 'none'}),
          ...((identifier || keyboardType) && {autoCorrect: false}),
          ...(area && {
            submitBehavior: 'newline',
            ...(ios ? {scrollEnabled: true, smartInsertDelete: false} : {textAlignVertical: 'top'}),
            maxHeight: 196,
          }),
          ...(submit && {onSubmitEditing: true}),
          ...((submit || search || (ios && header.keyboardType)) && {returnKeyType: search ? 'search' : 'done'}),
          // iOSの1行入力も連続入力で文字が抜けないようにUITextViewで受け、改行キーで確定する。
          ...((submit || search || (ios && !area)) && {submitBehavior: 'blurAndSubmit'}),
          ...(keyboardType && {keyboardType}),
          ...(ios && keyboardType && {
            spellCheck: false,
            smartInsertDelete: false,
          }),
          accessible: true,
          editable: !header.disabled,
          ...(header.watchFocus && {onFocus: true, onBlur: true}),
          ...(header.disabled && {accessibilityState: {disabled: true}}),
          numberOfLines: area ? 4 : 1,
          multiline: area || ios,
          onChange: !header.disabled,
          minHeight: area ? 112 : 48,
          ...padding,
          color: header.disabled ? disabledInk(background) : inputInk(background),
          ...layout,
          ...label,
        };
        if (props.editable) editableCount++;
        inputs.set(id, {parent, index: parent.children.length, kind, props, value,
          advance: header.advance, autoFocus: header.autoFocus});
        parent.children.push(null);
        return;
      }
      const {button, buttonKind, paragraph, text} = readLeaf(input, header, parent);
      if (button) {
        parent = add(parent, 'RCTView', button, buttonKind, button.accessibilityLabel);
        parent.id = id;
        buttons.set(id, parent);
      }
      const labelView = add(parent, 'RCTText', paragraph);
      const raw = add(labelView, 'RCTRawText', {text});
      if (button) parent.raw = raw;
      else texts.set(id, raw);
    }

    if (append) {
      const id = input.number();
      const scroll = [...scrolls].find(item => item.id === id);
      if (!scroll) throw new Error('Unknown oxide-native list');
      const content = scroll.children[0];
      if (input.number()) {
        const last = content.children.pop();
        buttons.delete(last.id);
      }
      const count = input.number();
      if (!input.number()) {
        scrolls.delete(scroll);
        scroll.endHeight = undefined;
        const {onScroll, scrollEventThrottle, ...props} = scroll.props;
        setProps(scroll, props);
      }
      // 追加した行だけを組み立て、表示済みの行は同じ親の下に残す。
      for (let i = 0; i < count; i++) {
        readView(content);
        assemble(content.children.at(-1));
      }
      rebuildPath(content);
      return tree;
    }

    const header = readHeader(input);
    // 画面の背景を上下の余白まで延ばす。半透明色は重ね塗りしない。
    const {kind, style} = header;
    const group = kind === 1 || kind === 2 || kind === 6 || kind === KEYED_COLUMN || kind === KEYED_ROW;
    const color = style.layout.backgroundColor;
    const backgroundColor = themed && group && (color >>> 24) === 255 ? color : -1;
    const root = add(null, insets ? 'RNCSafeAreaView' : 'RCTSafeAreaView', {
      ...(insets && {
        mode: 'padding',
        edges: {top: 'additive', bottom: 'additive', left: 'additive', right: 'additive'},
      }),
      ...center, flex: 1, backgroundColor, maxHeight,
    }, 'root');
    readView(root, header);
    if (inputs.size) attachFields();
    if (reported && inputs.get(reported.id) !== reported) reported = undefined;
    if (requested) refocus = undefined;
    if (focused) {
      if (inputs.get(focused.id) !== focused) {
        focused = moving = undefined;
      } else if (movedForward(focused) && (!requested || requested === focused)) {
        // iOSは入力先を外した通知が遅れて届くため、並べ替えの直後に同じ欄を選ぶ。
        if (ios) refocus = focused;
        const turn = moving = {};
        afterFrame(ios ? 1000 : 350, () => {
          if (moving === turn) moving = undefined;
        });
      }
    }
    assemble(root);
    if (requested && requested !== focused) moving = restoring = undefined;
    const toFocus = requested?.props.autoFocus ? undefined : requested;
    return {rootTag, root, texts, buttons, inputs, scrolls, toFocus, refocus};
  }

  function update(input) {
    const parents = new Set();
    while (input.more()) {
      const op = input.number();
      let item;
      if (op === 5) {
        const header = readHeader(input);
        const {button, buttonKind, paragraph, text} = readLeaf(input, header);
        const target = (button ? tree.buttons : tree.texts).get(header.id);
        if (!target) throw new Error('Unknown oxide-native leaf');
        if (button) {
          target.kind = buttonKind;
          target.key = button.accessibilityLabel;
          setProps(target, button);
        }
        item = button ? target.raw : target;
        setProps(item.parent, paragraph);
        setProps(item, {text});
      } else {
        if (op !== 2 && op !== 3) throw new Error('Unknown oxide-native operation');
        item = (op === 2 ? tree.texts : tree.inputs).get(input.number());
        if (!item) throw new Error('Unknown oxide-native text');
        const text = input.string();
        if (op === 2) setProps(item, {text});
        else if (!setValue(item, text)) continue;
      }
      for (let p = item.parent; p && !parents.has(p); p = p.parent) parents.add(p);
    }

    // 変更した要素からルートまでを複製する。共通の親は1回だけ複製する。
    function clone(item) {
      if (parents.has(item)) {
        item.node = fabric.cloneNodeWithNewChildren(item.node, item.children.map(clone));
      }
      return item.node;
    }
    if (!parents.size) return false;
    clone(tree.root);
    return true;
  }

  function render(rootTag, changes, reset = false, themed = false) {
    let offset = changes[0] === SKIP_STORE ? 1 : 0;
    if (changes.length === offset) return;
    if (changes[offset] === KEEP_PRESS) {
      offset++;
    } else if (pointer) {
      if (!ios) fabric.dispatchCommand(pointer.target.node, 'setPressed', [false]);
      pointer = null;
    }
    const input = reader(changes, offset);
    if (changes[offset] === APPEND_ROWS) {
      input.number();
      build(rootTag, input, true);
    } else if (changes[offset] === 1) {
      input.number();
      // 保存先が変わったら、古い入力欄に遅れて届く通知を新しい画面に渡さない。
      if (reset) tree = undefined;
      tree = build(rootTag, input, false, themed);
      fabric.registerEventHandler(onEvent);
    } else if (!update(input)) return;
    const field = changes[offset] === 1 && (tree.refocus ?? tree.toFocus);
    fabric.completeRoot(rootTag, [tree.root.node]);
    if (field && (field === tree.refocus || (field !== focused && field.autoFocus)) && tree.inputs.get(field.id) === field) {
      if (!ios && field === tree.refocus) waitForFocus(field);
      fabric.dispatchCommand(field.node, 'focus', []);
    }
    if (changes[offset] === 1) {
      const background = tree.root.props.backgroundColor;
      return background !== -1 && fieldBrightness(null, background) < 4.5 * 0.05 ? 'light-content' : 'dark-content';
    }
  }
  function fitKeyboard(rootTag, height) {
    if (!tree || height === maxHeight) return;
    maxHeight = height;
    const {root} = tree;
    root.props = {...root.props, maxHeight: height};
    root.node = fabric.cloneNodeWithNewProps(root.node, {maxHeight});
    fabric.completeRoot(rootTag, [root.node]);
    if (height) revealField();
  }
  // 開発中の差し替えでは同じ入力欄を引き継ぐ。描画が中断したら元の欄と操作先に戻す。
  function refresh(replace) {
    const before = {tree, focused, moving, reported, restoring};
    const items = new Map();
    const outer = backup;
    backup = items;
    try {
      return replace();
    } catch (error) {
      ({tree, focused, moving, reported, restoring} = before);
      for (const [item, prior] of items) {
        for (const key in item) {
          if (!Object.hasOwn(prior, key)) delete item[key];
        }
        Object.assign(item, prior);
      }
      throw error;
    } finally {
      backup = outer;
    }
  }
  return {render, fitKeyboard, refresh};
}

exports.createRenderer = createRenderer;
