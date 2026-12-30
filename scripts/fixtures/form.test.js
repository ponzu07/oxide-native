'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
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
    const fabric = {
      createNode(tag, name, root, props, handle) {
        if (props.editable) fields.set(props.accessibilityLabel ?? props.placeholder, handle);
        if (props.accessibilityRole === 'button') button = handle;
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
    const renderer = createRenderer((id, phase, value, y) => {
      renderer.render(1, phase === 4 ? app.change(id, value) : app.event(id, phase, value, y));
    }, fabric, platform);
    renderer.render(1, app.start());
    const submit = (label, text) => {
      const field = fields.get(label);
      const event = {text, eventCount: field.eventCount + 1};
      if (platform === 'android') emit(field, 'topChange', event);
      emit(field, 'topSubmitEditing', platform === 'ios' ? event : {text});
    };
    assert.deepEqual([...fields.keys()], ['Card name', 'Card number', 'Note']);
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
}
