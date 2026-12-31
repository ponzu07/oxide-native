'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

for (const platform of ['android', 'ios']) {
  test(platform + 'で入力中の行を移動しても通知と決定キーの移動先を取り違えない', async () => {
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
    const tap = i => emit(page.children[0].children[i], platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    const fields = () => page.children.slice(1).map(row => row.children[1]);
    const [shop, last] = fields();
    emit(shop, 'topChange', {text: '本', eventCount: 1});
    tap(0);
    const [added, kept] = fields();
    assert.equal(kept, shop);
    tap(1);
    assert.equal(fields()[2], shop);
    emit(shop, 'topChange', {text: '本屋📚', eventCount: 3});
    tap(0);
    emit(added, 'topChange', {text: '削除後', eventCount: 9});
    emit(shop, 'topChange', {text: '変換中', eventCount: 2});
    tap(1);
    assert.equal(fields()[0], shop);
    assert.equal(fields()[1], last);
    assert.equal(shop.value, '本屋📚');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(app.save())).values, ['', '本屋📚', '']);
    assert.equal(commands.length, 0);
    emit(shop, 'topSubmitEditing', {text: '本屋📚', eventCount: 3});
    assert.equal(commands.length, 1);
    assert.equal(commands[0][0], last);
    assert.equal(commands[0][1], 'focus');
  });
}
