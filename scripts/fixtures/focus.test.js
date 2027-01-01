'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

for (const platform of ['android', 'ios']) {
  test(platform + 'で欄を離れたときだけ空欄を判定し、入れ替えた行にも反映する', async () => {
    const app = converted(await import('../generated/app.mjs?' + platform));
    let emit;
    let page;
    const commands = [];
    const fabric = {
      createNode(tag, name, root, props, handle) { return {handle}; },
      registerEventHandler(handler) { emit = handler; },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      dispatchCommand(node, command) { commands.push([node.handle, command]); },
      completeRoot(tag, [root]) { page = root.handle.children[0]; },
    };
    const renderer = createRenderer((id, phase, value, y) => {
      renderer.render(1, phase === 4 ? app.change(id, value) : app.event(id, phase, value, y));
    }, fabric, platform);
    renderer.render(1, app.start());
    const state = () => JSON.parse(new TextDecoder().decode(app.save()));
    const swap = () => emit(page.children[0].children[0], platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    const check = (focused, changes, checked) => {
      const current = state();
      assert.equal(current.focused, focused);
      assert.equal(current.changes, changes);
      assert.deepEqual(current.checked, checked);
    };
    const fields = () => page.children.slice(1).map(row => row.children[1]);
    const [first, second] = fields();
    emit(first, 'topFocus', {});
    emit(first, 'topFocus', {});
    check(0, 1, [false, false]);
    emit(first, 'topSubmitEditing', {text: '', eventCount: 0});
    assert.equal(commands.length, 1);
    assert.equal(commands[0][0], second);
    assert.equal(commands[0][1], 'focus');
    emit(second, 'topFocus', {});
    emit(first, 'topBlur', {});
    check(1, 3, [true, false]);
    emit(second, 'topChange', {text: '本', eventCount: 1});
    swap();
    assert.equal(fields()[0], second);
    const destination = fields()[1];
    if (platform === 'ios') {
      // 交換前の欄から遅れて届く通知が、現在の入力や移動先を変えないことを確認する。
      assert.notEqual(destination, first);
      emit(first, 'topFocus', {});
      emit(first, 'topChange', {text: '前の欄', eventCount: 42});
      emit(first, 'topSubmitEditing', {text: '前の欄', eventCount: 42});
      emit(first, 'topBlur', {});
    } else {
      assert.equal(destination, first);
    }
    check(1, 3, [true, false]);
    assert.deepEqual(state().names, ['', '本']);
    assert.equal(commands.length, 1);
    emit(second, 'topChange', {text: '本屋📚', eventCount: 3});
    check(1, 3, [true, false]);
    assert.deepEqual(state().names, ['', '本屋📚']);
    emit(second, 'topSubmitEditing', {text: '本屋📚', eventCount: 3});
    assert.equal(commands.length, 2);
    assert.equal(commands[1][0], destination);
    assert.equal(commands[1][1], 'focus');
    emit(second, 'topBlur', {});
    emit(destination, 'topFocus', {});
    check(0, 5, [false, true]);
    emit(destination, 'topChange', {text: '雑貨', eventCount: 1});
    emit(destination, 'topBlur', {});
    emit(destination, 'topBlur', {});
    check(null, 6, [true, true]);
    assert.deepEqual(state().names, ['雑貨', '本屋📚']);
    emit(second, 'topFocus', {});
    swap();
    swap();
    assert.equal(fields()[0], second);
    assert.equal(fields()[1].value, '雑貨');
    assert.deepEqual(state().names, ['雑貨', '本屋📚']);
    check(1, 7, [true, false]);
  });
}
