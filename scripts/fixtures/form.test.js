'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createSession} = require('oxide-native/src/session');
const {createRenderer} = require('oxide-native/src/fabric');

function luminance(color) {
  const [r, g, b] = [16, 8, 0].map(shift => {
    const value = ((color >>> shift) & 255) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const platform of ['android', 'ios']) {
  test(`${platform}のフォームで次の欄に進み、先頭の0を保ってプレビューから編集に戻る`, async () => {
    const app = converted(await import(`../generated/app.mjs?${platform}`));
    const fields = new Map();
    const moves = [];
    let emit;
    let button;
    let title;
    const fabric = {
      createNode(tag, name, root, props, handle) {
        if (props.editable) fields.set(props.accessibilityLabel ?? props.placeholder, handle);
        if (props.accessibilityRole === 'button') button = handle;
        if (props.accessibilityRole === 'header') title = handle;
        return {tag, handle};
      },
      registerEventHandler(handler) { emit = handler; },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      dispatchCommand(node, command) {
        if (command === 'setPressed' || command === 'hotspotUpdate') return;
        assert.equal(command, 'focus');
        moves.push(node.handle.props.accessibilityLabel);
      },
      completeRoot() {},
    };
    const renderer = createRenderer((...args) => session.dispatch(...args), fabric, platform);
    const session = createSession(app, null, changes => renderer.render(1, changes));
    session.start();
    assert.equal(title.children[0].props.text, 'New card');
    const submit = (label, text) => {
      const field = fields.get(label);
      const event = {text, eventCount: field.eventCount + 1};
      if (platform === 'android') emit(field, 'topChange', event);
      emit(field, 'topSubmitEditing', platform === 'ios' ? event : {text});
    };
    assert.deepEqual([...fields.keys()], ['Card name', 'Card number', 'Note']);
    const ids = ['card-name', 'card-number', 'card-note'];
    assert.deepEqual([...fields.values()].map(item => item.props.testID), ids);
    assert.equal(button.props.testID, 'card-preview');
    for (const [name, {props}] of fields) {
      const background = luminance(props.backgroundColor) + 0.05;
      for (const color of [props.placeholderTextColor, props.color]) {
        const contrast = background / (luminance(color) + 0.05);
        assert.ok(contrast >= 4.5, name + 'のコントラスト比 ' + contrast.toFixed(2));
      }
    }
    submit('Note', '');
    assert.equal(button.props.accessibilityState.disabled, true);
    assert.equal(button.props.accessibilityLabel, 'Preview');
    submit('Card name', '図書館📚');
    submit('Card number', '000314159');
    assert.deepEqual(moves, ['Card number', 'Note']);
    assert.equal(button.props.accessibilityState.disabled, false);
    submit('Note', 'カードA');
    assert.equal(button.props.accessibilityLabel, 'Edit');
    assert.equal(title.children[0].props.text, '図書館📚');
    assert.equal(button.props.testID, 'card-edit');
    const saved = JSON.parse(new TextDecoder().decode(app.save()));
    assert.deepEqual(saved, {name: '図書館📚', number: '000314159', note: 'カードA', preview: true});
    fields.clear();
    if (platform === 'android') {
      renderer.render(1, app.event(0, 8, 0, 0));
      assert.equal(app.event(0, 8, 0, 0).length, 0);
    } else {
      emit(button, 'topAccessibilityTap', {});
    }
    assert.equal(button.props.accessibilityLabel, 'Preview');
    assert.deepEqual([...fields.values()].map(field => field.value), ['図書館📚', '000314159', 'カードA']);
    assert.deepEqual([...fields.values()].map(item => item.props.testID), ids);
    assert.equal(title.children[0].props.text, 'New card');

    const tap = {identifier: 1, pageX: 10, pageY: 8};
    const change = (label, text) => {
      const field = fields.get(label);
      emit(field, 'topChange', {text, eventCount: field.eventCount + 1});
    };
    const previous = button;
    emit(previous, 'topTouchStart', tap);
    change('Card number', '');
    emit(previous, 'topTouchEnd', tap);
    assert.equal(button.props.accessibilityState.disabled, true);
    change('Card number', '00031415');
    assert.equal(button.props.accessibilityState.disabled, false);
    const preview = button;
    emit(preview, 'topTouchStart', tap);
    change('Card number', '000314159');
    emit(preview, 'topTouchEnd', tap);
    assert.equal(button.props.accessibilityLabel, 'Edit');
    const latest = JSON.parse(new TextDecoder().decode(app.save()));
    assert.equal(latest.number, '000314159');
    assert.equal(latest.preview, true);
  });

  test(platform + 'のカード入力で空欄を離れてから警告し、修正中のカーソルを保つ', async () => {
    const app = converted(await import('../generated/app.mjs?validation-' + platform));
    let emit;
    let root;
    const moves = [];
    const fabric = {
      createNode(tag, name, root, props, handle) { return {handle}; },
      registerEventHandler(handler) { emit = handler; },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      dispatchCommand(node, command) { moves.push([node.handle, command]); },
      completeRoot(tag, [node]) { root = node.handle; },
    };
    const renderer = createRenderer((...args) => session.dispatch(...args), fabric, platform);
    const session = createSession(app, null, changes => renderer.render(1, changes));
    session.start();
    function nodes(node = root) {
      return [node, ...node.children.flatMap(item => nodes(item))];
    }
    const fields = () => nodes().filter(n => n.props.editable);
    const [name, number, note] = fields();
    const check = (...errors) => {
      const current = fields();
      assert.equal(current.length, 3);
      for (const [i, field] of [name, number, note].entries()) assert.equal(current[i], field);
      assert.deepEqual(nodes().map(n => n.props.text).filter(text => text?.startsWith('Enter ')), errors);
    };
    const change = (field, text) => emit(field, 'topChange', {text, eventCount: field.eventCount + 1});
    const submit = field => emit(field, 'topSubmitEditing', {text: field.value, eventCount: field.eventCount});
    check();
    emit(name, 'topFocus', {});
    change(name, '　');
    check();
    submit(name);
    assert.equal(moves[0][0], number);
    emit(name, 'topBlur', {});
    emit(number, 'topFocus', {});
    check('Enter a card name');
    submit(number);
    assert.equal(moves[1][0], note);
    emit(note, 'topFocus', {});
    emit(number, 'topBlur', {});
    check('Enter a card name', 'Enter a card number');
    emit(number, 'topFocus', {});
    check('Enter a card name');
    change(number, '000314159');
    emit(number, 'topBlur', {});
    emit(name, 'topFocus', {});
    check();
    change(name, 'としょ');
    change(name, '図書館📚');
    emit(name, 'topBlur', {});
    check();
    assert.equal(moves.length, 2);
    assert.equal(nodes().find(n => n.props.accessibilityLabel === 'Preview').props.accessibilityState.disabled, false);
    submit(note);
    const current = JSON.parse(new TextDecoder().decode(app.save()));
    assert.equal(current.number, '000314159');
    assert.equal(current.name, '図書館📚');
    assert.equal(current.preview, true);
    assert.deepEqual(Object.keys(current).sort(), ['name', 'note', 'number', 'preview']);
  });
}
