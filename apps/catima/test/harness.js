// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');
const {createController} = require('../lib/controller');
const {barcodePng} = require('../lib/barcode');
const {sharedCards} = require('../lib/transfer');

async function boot(
  db = {},
  perform = async () => ({type: 'Cancel'}),
  capabilities = {},
  platform = 'android',
  previous,
  present = manager => manager,
) {
  let screen;
  let focused;
  let image;
  const errors = [];
  const manager = {
    createNode(tag, name, root, props, handle) {
      return {name, props, handle, children: []};
    },
    appendChild(parent, child) {
      parent.children.push(child);
    },
    cloneNodeWithNewProps(node, props) {
      return {...node, props: {...node.props, ...props}};
    },
    cloneNodeWithNewChildren(node, children) {
      return {...node, children};
    },
    completeRoot(tag, roots) {
      screen = roots[0];
    },
    registerEventHandler(handler) {
      manager.emit = handler;
    },
    dispatchCommand(node, command) {
      if (command === 'focus') {
        focused = node.props.accessibilityLabel ?? (!node.handle.value && node.props.placeholder);
      }
    },
  };
  const renderer = createRenderer((...args) => app.dispatch(...args), present(manager), platform, name => app.preview(name));
  const engine = converted(await import('../generated/app.mjs'));
  let snapshots = 0;
  const counted = {
    ...engine,
    store() {
      snapshots++;
      return engine.store();
    },
  };
  const app = createController(counted, {
    capabilities,
    refresh: renderer.refresh,
    defer: db.defer,
    displaySettings: () => ({dark: !!db.dark, wide: !!db.wide, large_text: !!db.largeText, search_only: !!db.searchOnly}),
    storage: {
      read: () => db.value,
      readOrder: () => db.order,
      writeOrder(value) {
        if (db.full) throw new Error('full');
        db.order = value;
      },
      readImage: key => db.images?.get(key),
      write(value, wallet, pending) {
        if (db.full) throw new Error('full');
        if (pending.size) db.images = new Map([...(db.images ?? []), ...pending]);
        db.value = value;
      },
    },
    perform,
    barcodePng,
    dismiss() {},
    error: e => errors.push(e),
    render(changes, picture) {
      image = picture;
      renderer.render(11, changes);
    },
  });
  app.start(previous);
  function nodes(n) {
    return [n, ...n.children.flatMap(nodes)];
  }
  function field(label) {
    const node = nodes(screen).find(n => n.props.editable && (n.props.accessibilityLabel ?? n.props.placeholder) === label);
    assert.ok(node, '入力欄が見つかりません ' + label);
    return node;
  }
  function button(label) {
    const match = nodes(screen).find(n => !n.props.editable && n.props.accessibilityLabel === label);
    assert.ok(match, 'ボタンが見つかりません ' + label);
    return match;
  }
  function touch(label, {cancel = false, beforeRelease} = {}) {
    const {handle} = button(label);
    const point = {identifier: 1, pageX: 2, pageY: 3};
    manager.emit(handle, 'topTouchStart', point);
    beforeRelease?.();
    manager.emit(handle, cancel ? 'topTouchCancel' : 'topTouchEnd', point);
  }
  return {
    field,
    replace: app.replace,
    touch,
    focus(label, active = true) {
      manager.emit(field(label).handle, active ? 'topFocus' : 'topBlur', {});
    },
    buttonText: label => button(label).children[0],
    buttonProps: label => button(label).props,
    cardColumns(label) {
      const parent = child => nodes(screen).find(n => n.children.includes(child));
      const row = parent(parent(button(label)));
      assert.equal(row.props.flexDirection, 'row');
      return row.children.length;
    },
    pageProps: () => screen.children[0].props,
    selected: label => button(label).props.accessibilityState.selected,
    tap(label) {
      if (platform !== 'ios') return touch(label);
      const match = button(label);
      assert.equal(match.props.onAccessibilityTap, true);
      return manager.emit(match.handle, 'topAccessibilityTap', {});
    },
    enter(label) {
      const {handle, props} = field(label);
      assert.equal(props.onSubmitEditing, true);
      focused = undefined;
      const text = handle.value;
      const event = platform === 'ios' ? {text, eventCount: handle.eventCount} : {text};
      manager.emit(handle, 'topSubmitEditing', event);
      return focused;
    },
    type(label, ...values) {
      const node = field(label);
      const number = label === '会員番号' || label === 'バーコードの値';
      const note = label === 'メモ';
      if (note) {
        assert.equal(node.props.multiline, true);
        assert.equal(node.props.submitBehavior, 'newline');
      }
      if (platform === 'ios') {
        assert.equal(node.name, node.props.multiline ? 'RCTMultilineTextInputView' : 'RCTSinglelineTextInputView');
        if (number) assert.equal(node.props.keyboardType, 'numbers-and-punctuation');
        assert.equal(node.props.accessibilityLabel ?? (!node.handle.value && node.props.placeholder), label);
      }
      if (number) assert.equal(node.props.autoCorrect, false);
      // 同じ入力欄に届く連続した通知を、途中の再描画後も送り続ける。
      for (const text of values)
        manager.emit(node.handle, 'topChange', {text, eventCount: node.handle.eventCount + 1});
    },
    state: () => JSON.parse(engine.store()),
    snapshots: () => snapshots,
    headings: () => nodes(screen)
      .filter(n => n.props.accessible && n.props.accessibilityRole === 'header')
      .map(n => n.props.accessibilityLabel ?? n.children[0].props.text),
    selectableText: () => nodes(screen).filter(n => n.props.selectable).map(n => n.children[0].props.text),
    labels: () =>
      nodes(screen)
        .flatMap(n => [n.props.text, n.props.accessibilityLabel])
        .filter(Boolean),
    get image() {
      return image;
    },
    get preview() {
      return nodes(screen).find(n => n.name === 'RCTImageView')?.props;
    },
    errors,
    back: () => app.back(),
    close: () => app.close(),
    offer: response => app.offer(response),
    share: text => app.offer(sharedCards(text)),
    refresh: () => app.refresh(),
    scrollAreas: () => nodes(screen).filter(n => n.name === 'RCTScrollView').length,
    background: () => screen.children[0].props.backgroundColor,
  };
}

exports.boot = boot;
