'use strict';

// AndroidのFabricには偶数を使い、開発用の画面が使う小さい番号を避ける。
let nextTag = 1000000;

const phases = {topTouchStart: 0, topTouchMove: 1, topTouchEnd: 2, topTouchCancel: 3};
const center = {alignItems: 'center', justifyContent: 'center'};

function createRenderer(dispatch, fabric = globalThis.nativeFabricUIManager) {
  if (!fabric) throw new Error('Fabric is unavailable. Run the app on Android.');

  let tree;
  let pointer = null;

  function onEvent(target, type, event) {
    if (!tree.buttons.has(target)) return;
    const {id, node} = target;
    // キーボードや読み上げ操作ではタッチの代わりにクリックだけが届く。
    if (type === 'topClick' && !('pointerType' in event) && pointer === null) {
      dispatch(id, 0, 0, 0);
      dispatch(id, 2, 0, 0);
      return;
    }
    const phase = phases[type];
    if (phase === undefined) return;
    if (phase === 0) {
      if (pointer !== null) return;
      pointer = event.identifier;
    } else if (pointer !== event.identifier) {
      return;
    }

    if (phase < 2) {
      fabric.dispatchCommand(node, 'hotspotUpdate', [event.locationX, event.locationY]);
      if (phase === 0) fabric.dispatchCommand(node, 'setPressed', [true]);
    } else {
      pointer = null;
      fabric.dispatchCommand(node, 'setPressed', [false]);
    }
    dispatch(id, phase, event.pageX, event.pageY);
  }

  function build(rootTag, input) {
    const texts = new Map();
    const buttons = new Set();

    function add(parent, name, props) {
      // Fabric側はイベントの宛先を弱参照で持つ。表示中はJS側で保持する。
      const item = {parent, children: []};
      item.node = fabric.createNode(nextTag, name, rootTag, props, item);
      nextTag += 2;
      if (parent) {
        parent.children.push(item);
        fabric.appendChild(parent.node, item.node);
      }
      return item;
    }

    function readView(parent) {
      const kind = input.number();
      const id = input.number();
      const padding = input.number();
      const gap = input.number();
      const fontSize = input.number();
      if (kind === 1 || kind === 2) {
        const group = add(parent, 'RCTView', {
          flexDirection: kind === 1 ? 'column' : 'row',
          alignItems: 'center',
          gap,
          padding,
        });
        const count = input.number();
        for (let i = 0; i < count; i++) readView(group);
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
          focusable: true,
          pointerEvents: 'box-only',
          minWidth: 64,
          minHeight: 48,
          padding,
          borderRadius: 24,
          overflow: 'hidden',
          backgroundColor: 0xff1759be | 0,
          nativeForegroundAndroid: {type: 'RippleAndroid', color: 0x40ffffff, borderless: false},
        });
        parent.id = id;
        buttons.add(parent);
      }
      const label = add(parent, 'RCTText', {
        fontSize,
        padding: button ? 0 : padding,
        color: button ? -1 : 0xff192637 | 0,
        textAlign: 'center',
      });
      const raw = add(label, 'RCTRawText', {text});
      if (!button) texts.set(id, raw);
    }

    const root = add(null, 'RCTView', {...center, flex: 1, backgroundColor: -1});
    readView(root);
    return {root, texts, buttons};
  }

  function update(input) {
    const parents = new Set();
    while (input.more()) {
      if (input.number() !== 2) throw new Error('Unknown oxide-native operation');
      const item = tree.texts.get(input.number());
      if (!item) throw new Error('Unknown oxide-native text');
      item.node = fabric.cloneNodeWithNewProps(item.node, {text: input.string()});
      for (let p = item.parent; p && !parents.has(p); p = p.parent) parents.add(p);
    }

    // 変更した文字からルートまでを複製する。共通の親は1回だけ複製する。
    function clone(item) {
      if (parents.has(item)) {
        item.node = fabric.cloneNodeWithNewChildren(item.node, item.children.map(clone));
      }
      return item.node;
    }
    clone(tree.root);
  }

  function render(rootTag, changes) {
    if (!changes.length) return;
    const input = reader(changes);
    if (changes[0] === 1) {
      input.number();
      tree = build(rootTag, input);
      pointer = null;
      fabric.registerEventHandler(onEvent);
    } else {
      update(input);
    }
    fabric.completeRoot(rootTag, [tree.root.node]);
  }
  return {render};
}

function reader(changes) {
  let offset = 0;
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
