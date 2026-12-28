'use strict';

const {DOWN, MOVE, UP, CANCEL, CHANGE, SUBMIT, END_REACHED, SKIP_STORE} = require('./protocol');

// Fabricの偶数タグを使い、開発用の画面が使う小さい番号を避ける。
let nextTag = 1000000;

const phases = {topTouchStart: DOWN, topTouchMove: MOVE, topTouchEnd: UP, topTouchCancel: CANCEL};
const center = {alignItems: 'center', justifyContent: 'center'};
const alignments = ['center', 'flex-start', 'stretch'];
const INPUT = 5;
const IDENTIFIER = 7;

function isInput(kind) {
  return kind === INPUT || kind === IDENTIFIER;
}

function uniqueValues(fields) {
  const values = new Map();
  for (const field of fields) values.set(field.value, values.has(field.value) ? null : field);
  return values;
}

function matchFields(old, next) {
  if (!old.length) return;
  // 単独の欄は「追加」から「編集」など、案内文が変わっても使い続ける。
  if (old.length === 1 && next.length === 1 && old[0].kind === INPUT && next[0].kind === INPUT) {
    next[0].previous = old[0];
    return;
  }
  const groups = new Map();
  function group({kind, props}) {
    // 番号欄は入力例が変わっても読み上げ名で同じ欄を追跡する。
    const key = kind === IDENTIFIER ? 'id:' + props.accessibilityLabel : 'text:' + props.placeholder;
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

function readStyle(input, extended) {
  const padding = input.number();
  const gap = input.number();
  const fontSize = input.number();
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

function createRenderer(dispatch, fabric = globalThis.nativeFabricUIManager, platform = 'android') {
  if (!fabric) throw new Error('Fabric is unavailable. Run the app on Android or iOS.');

  const ios = platform === 'ios';
  let tree;
  let pointer = null;
  let maxHeight = null;

  function onEvent(target, type, event) {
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
        dispatch(target.id, END_REACHED, 0, 0);
      }
      return;
    }
    if (target && tree.inputs.get(target.id) === target) {
      if (!ios && type === 'topTouchEnd') {
        fabric.dispatchCommand(target.node, 'focus', []);
        return;
      }
      const submit = type === 'topSubmitEditing' && target.props.onSubmitEditing;
      if (!submit && type !== 'topChange') return;
      if (typeof event.text !== 'string' || event.eventCount < target.eventCount) return;
      if (event.eventCount > target.eventCount) {
        target.eventCount = event.eventCount;
        if (!submit || event.text !== target.value) {
          target.value = event.text;
          dispatch(target.id, CHANGE, event.text);
          // Rustが入力を整形しても、端末が整形前の文字で決定を通知することがある。
          target.unformatted = target.props.onSubmitEditing && target.value !== event.text ? event.text : undefined;
        }
      }
      // Androidの決定通知には編集番号がない。編集後に戻した下書きへ古い決定を適用しない。
      if (submit && (event.text === target.value || event.text === target.unformatted) &&
          tree.inputs.get(target.id) === target && target.props.onSubmitEditing) {
        target.unformatted = undefined;
        dispatch(target.id, SUBMIT, 0, 0);
      }
      return;
    }
    if (!tree.buttons.has(target)) return;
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
      ? event.changedTouches.find(t => t.target === event.target && (pointer === null || pointer === t.identifier))
      : event;
    if (!touch) return;
    if (phase === DOWN) {
      if (pointer !== null) return;
      pointer = touch.identifier;
    } else if (pointer !== touch.identifier) {
      return;
    }

    if (phase === UP || phase === CANCEL) pointer = null;
    if (!ios) {
      if (phase === DOWN || phase === MOVE) fabric.dispatchCommand(node, 'hotspotUpdate', [touch.locationX, touch.locationY]);
      if (phase !== MOVE) fabric.dispatchCommand(node, 'setPressed', [phase === DOWN]);
    }
    dispatch(id, phase, touch.pageX, touch.pageY);
  }

  function setValue(item, text) {
    // 変換中の文字を書き戻すと、変換やカーソル位置が失われる。
    if (item.value === text) return false;
    item.unformatted = undefined;
    item.value = text;
    const props = {text, mostRecentEventCount: item.eventCount};
    item.node = fabric.cloneNodeWithNewProps(item.node, props);
    fabric.dispatchCommand(item.node, 'setTextAndSelection', [
      item.eventCount, text, text.length, text.length,
    ]);
    return true;
  }

  function build(rootTag, input) {
    const texts = new Map();
    const buttons = new Set();
    const scrolls = new Set();
    const inputs = new Map();

    function previousChild(parent, kind, key) {
      if (!parent) return tree?.root;
      if (!parent.previous || !kind) return;
      if (kind === 6) {
        return parent.previous.find((item) => item.kind === kind && item.key === key && !item.previous);
      }
      // 案内文が増減しても、その下の行や列にある入力欄を作り直さない。
      if (kind === 1 || kind === 2) {
        while (parent.nextGroup < parent.previous.length) {
          const child = parent.previous[parent.nextGroup++];
          if (child.kind === 1 || child.kind === 2) return child;
        }
        return;
      }
      return parent.previous[parent.children.length];
    }

    function create(parent, name, props, kind, key, previous, value) {
      let item;
      if (kind && previous?.kind === kind) {
        item = previous;
        item.previous = item.children;
        item.children = [];
        item.nextGroup = 0;
        const diff = {};
        for (const key in props) {
          if (props[key] !== item.props[key]) diff[key] = props[key];
        }
        for (const key in item.props) {
          if (!(key in props)) diff[key] = null;
        }
        if (Object.keys(diff).length) item.node = fabric.cloneNodeWithNewProps(item.node, diff);
        if (isInput(kind)) setValue(item, value);
      } else {
        // Fabric側はイベントの宛先を弱参照で持つ。表示中はJS側で保持する。
        item = {kind, key, parent, children: []};
        let initial = props;
        if (isInput(kind)) {
          item.value = value;
          item.eventCount = 0;
          initial = {...props, text: value, mostRecentEventCount: 0};
        }
        item.node = fabric.createNode(nextTag, name, rootTag, initial, item);
        nextTag += 2;
      }
      item.props = props;
      return item;
    }

    function add(parent, name, props, kind, key) {
      const item = create(parent, name, props, kind, key, previousChild(parent, kind, key));
      if (parent) parent.children.push(item);
      return item;
    }

    function attachFields() {
      // 行ごとに1欄だけのフォームでも、行の削除を入力先の変更と取り違えない。
      if (tree?.inputs.size) matchFields([...tree.inputs.values()], [...inputs.values()]);
      for (const [id, {parent, index, kind, props, value, previous}] of inputs) {
        const name = !ios ? 'AndroidTextInput'
          : kind === IDENTIFIER ? 'RCTMultilineTextInputView' : 'RCTSinglelineTextInputView';
        // Fabricのノードは別の親に移さない。
        const kept = previous?.parent === parent ? previous : undefined;
        const field = create(parent, name, props, kind, undefined, kept, value);
        field.id = id;
        parent.children[index] = field;
        inputs.set(id, field);
      }
    }

    function assemble(item) {
      const children = item.children.map(assemble);
      if (item.previous) {
        if (children.length || item.previous.length) {
          item.node = fabric.cloneNodeWithNewChildren(item.node, children);
        }
        delete item.previous;
      } else {
        for (const child of children) fabric.appendChild(item.node, child);
      }
      return item.node;
    }

    function readView(parent) {
      // 決定キーと末尾へのスクロールは、操作を登録した要素だけが通知する。
      const encoded = input.number();
      const action = encoded >= 20;
      const code = action ? encoded - 20 : encoded;
      const extended = code >= 10;
      const kind = extended ? code - 10 : code;
      if (action && kind !== 6 && !isInput(kind)) throw new Error('Unknown oxide-native view');
      const id = input.number();
      const {padding, gap, layout, label, align} = readStyle(input, extended);
      if (parent === root && (layout.flex || kind === 6)) layout.alignSelf = 'stretch';
      if (kind === 1 || kind === 2 || kind === 6) {
        const scroll = kind === 6;
        if (scroll) {
          parent = add(parent, 'RCTScrollView', {
            flexGrow: 1,
            flexShrink: 1,
            overflow: 'scroll',
            ...(ios && {keyboardDismissMode: 'on-drag'}),
            ...(action && {onScroll: true, scrollEventThrottle: 64}),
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
          padding,
        }, scroll ? 'content' : kind);
        const count = input.number();
        for (let i = 0; i < count; i++) readView(group);
        return;
      }
      if (isInput(kind)) {
        const submit = action;
        const value = input.string();
        const placeholder = input.string();
        const identifier = kind === IDENTIFIER;
        const accessibilityLabel = identifier ? input.string() : placeholder;
        const props = {
          placeholder,
          placeholderTextColor: 0xff69798b | 0,
          ...(!ios && {underlineColorAndroid: 0, focusable: true}),
          ...((ios || identifier) && {accessibilityLabel, autoCapitalize: 'none'}),
          ...(identifier && {autoCorrect: false}),
          // iOSで番号を続けて入力すると桁が抜けるため、UITextViewで受けて改行キーで確定する。
          ...(submit && {onSubmitEditing: true, returnKeyType: 'done'}),
          ...((submit || (ios && identifier)) && {submitBehavior: 'blurAndSubmit'}),
          ...(ios && identifier && {
            keyboardType: 'numbers-and-punctuation',
            spellCheck: false,
            smartInsertDelete: false,
          }),
          accessible: true,
          editable: true,
          numberOfLines: 1,
          multiline: ios && identifier,
          onChange: true,
          minHeight: 48,
          padding,
          color: 0xff192637 | 0,
          ...layout,
          ...label,
        };
        inputs.set(id, {parent, index: parent.children.length, kind, props, value});
        parent.children.push(null);
        return;
      }
      if (kind !== 3 && kind !== 4) throw new Error('Unknown oxide-native view');
      const text = input.string();
      const button = kind === 4;
      if (button) {
        parent = add(parent, 'RCTView', {
          ...center,
          accessible: true,
          accessibilityRole: 'button',
          accessibilityLabel: text,
          pointerEvents: 'box-only',
          minWidth: extended ? 44 : 64,
          minHeight: 48,
          padding,
          borderRadius: 24,
          overflow: 'hidden',
          backgroundColor: 0xff1759be | 0,
          ...(ios ? {onAccessibilityTap: true} : {
            focusable: true,
            nativeForegroundAndroid: {
              type: 'RippleAndroid',
              color: 0x40000000 | ((label.color ?? -1) & 0xffffff),
              borderless: false,
            },
          }),
          ...layout,
        });
        parent.id = id;
        buttons.add(parent);
      }
      const paragraph = add(parent, 'RCTText', {
        ...(ios && {accessible: !button}),
        padding: button ? 0 : padding,
        color: button ? -1 : 0xff192637 | 0,
        textAlign: align === 1 ? 'left' : 'center',
        ...(!button && layout),
        ...label,
      });
      const raw = add(paragraph, 'RCTRawText', {text});
      if (!button) texts.set(id, raw);
    }

    const root = add(null, 'RCTSafeAreaView', {
      ...center, flex: 1, backgroundColor: -1, maxHeight,
    }, 'root');
    readView(root);
    if (inputs.size) attachFields();
    assemble(root);
    return {root, texts, buttons, inputs, scrolls};
  }

  function update(input) {
    const parents = new Set();
    while (input.more()) {
      const op = input.number();
      if (op !== 2 && op !== 3) throw new Error('Unknown oxide-native operation');
      const item = (op === 2 ? tree.texts : tree.inputs).get(input.number());
      if (!item) throw new Error('Unknown oxide-native text');
      const text = input.string();
      if (op === 2) item.node = fabric.cloneNodeWithNewProps(item.node, {text});
      else if (!setValue(item, text)) continue;
      for (let p = item.parent; p && !parents.has(p); p = p.parent) parents.add(p);
    }

    // 変更した文字からルートまでを複製する。共通の親は1回だけ複製する。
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

  function render(rootTag, changes, reset = false) {
    const offset = changes[0] === SKIP_STORE ? 1 : 0;
    if (changes.length === offset) return;
    const input = reader(changes, offset);
    if (changes[offset] === 1) {
      input.number();
      // 保存先が変わったら、古い入力欄に遅れて届く通知を新しい画面に渡さない。
      if (reset) tree = undefined;
      tree = build(rootTag, input);
      pointer = null;
      fabric.registerEventHandler(onEvent);
    } else if (!update(input)) return;
    fabric.completeRoot(rootTag, [tree.root.node]);
  }
  function fitKeyboard(rootTag, height) {
    if (!tree || height === maxHeight) return;
    maxHeight = height;
    const {root} = tree;
    root.props = {...root.props, maxHeight: height};
    root.node = fabric.cloneNodeWithNewProps(root.node, {maxHeight});
    fabric.completeRoot(rootTag, [root.node]);
  }
  return {render, fitKeyboard};
}

function reader(changes, offset) {
  function number() {
    if (offset >= changes.length) throw new Error('Incomplete oxide-native changes');
    return changes[offset++];
  }
  function string() {
    const length = number();
    let text = '';
    for (let i = 0; i < length; i++) text += String.fromCodePoint(number());
    return text;
  }
  return {number, string, more: () => offset < changes.length};
}

exports.createRenderer = createRenderer;
