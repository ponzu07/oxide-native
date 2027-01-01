'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

for (const platform of ['android', 'ios']) {
  test(platform + 'で会員番号をロックした間だけ決定キーでメモに進む', async () => {
    const app = converted(await import(`../generated/app.mjs?${platform}`));
    const fields = new Map();
    const moves = [];
    let emit;
    let button;
    const fabric = {
      registerEventHandler(handler) { emit = handler; },
      createNode(tag, name, root, props, handle) {
        if (props.editable !== undefined) fields.set(props.accessibilityLabel ?? props.placeholder, handle);
        if (props.accessibilityRole === 'button') button = handle;
        return {handle};
      },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      completeRoot() {},
      dispatchCommand(node, command) {
        assert.equal(command, 'focus');
        moves.push(node.handle.props.accessibilityLabel);
      },
    };
    const renderer = createRenderer((id, phase, value, y) => {
      renderer.render(1, phase === 4 ? app.change(id, value) : app.event(id, phase, value, y));
    }, fabric, platform);
    const tap = () => emit(button, platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    const submit = (field, text) => {
      const event = {text, eventCount: field.eventCount + 1};
      if (platform === 'android') emit(field, 'topChange', event);
      emit(field, 'topSubmitEditing', platform === 'ios' ? event : {text});
    };
    renderer.render(1, app.start());
    const first = fields.get('Number');
    assert.equal(first.props.maxLength, 6);
    assert.equal(first.props.keyboardType, 'number-pad');
    assert.equal(fields.get('Name').props.maxLength, 8);
    assert.equal(fields.get('Memo').props.maxLength, 16);
    submit(fields.get('Name'), '図書館');
    submit(first, '0007');
    assert.deepEqual(moves, ['Number', 'Memo']);
    tap();
    const locked = fields.get('Number');
    assert.equal(locked.props.editable, false);
    assert.equal(locked.props.accessibilityState.disabled, true);
    assert.equal(locked.value, '0007');
    assert.equal(button.props.accessibilityLabel, 'Edit number');
    assert.equal(locked.props.maxLength, 6);
    assert.equal(locked.props.keyboardType, 'number-pad');
    assert.equal(fields.get('Name').props.maxLength, 4);
    submit(fields.get('Name'), '図書館A');
    submit(locked, '1');
    assert.deepEqual(moves, ['Number', 'Memo', 'Memo']);
    tap();
    assert.equal(fields.get('Number').props.editable, true);
    assert.equal(fields.get('Number').props.keyboardType, 'number-pad');
    submit(first, '2');
    submit(locked, '3');
    const saved = () => JSON.parse(new TextDecoder().decode(app.save()));
    assert.equal(fields.get('Name').props.maxLength, 8);
    assert.deepEqual(saved(), {name: '図書館A', number: '0007', memo: '', locked: false});
    submit(fields.get('Name'), '図書館B');
    submit(fields.get('Number'), '00071');
    assert.deepEqual(moves, ['Number', 'Memo', 'Memo', 'Number', 'Memo']);
    assert.equal(saved().number, '00071');
  });
}
