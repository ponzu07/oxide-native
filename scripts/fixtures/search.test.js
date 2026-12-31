'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

for (const platform of ['android', 'ios']) {
  test(platform + 'の検索キーで確定した最後の文字を1回だけ検索する', async () => {
    const app = converted(await import(`../generated/app.mjs?${platform}`));
    let emit, field;
    const fabric = {
      registerEventHandler(handler) { emit = handler; },
      createNode(tag, name, root, props, handle) {
        if (props.editable) field = handle;
        return {handle};
      },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      completeRoot() {},
    };
    const renderer = createRenderer((id, phase, value, y) => {
      renderer.render(1, phase === 4 ? app.change(id, value) : app.event(id, phase, value, y));
    }, fabric, platform);
    renderer.render(1, app.start());
    const original = field;
    assert.equal(field.props.returnKeyType, 'search');
    assert.equal(field.props.accessibilityLabel, 'Search');
    assert.equal(field.props.disableFullscreenUI, platform === 'android' ? true : undefined);
    const saved = () => JSON.parse(new TextDecoder().decode(app.save()));
    emit(field, 'topChange', {text: '0', eventCount: 1});
    assert.deepEqual(saved(), {query: '0', searches: []});
    const query = '007図書館📚';
    const final = {text: query, eventCount: 2};
    if (platform === 'android') emit(field, 'topChange', final);
    emit(field, 'topSubmitEditing', platform === 'ios' ? final : {text: query});
    emit(field, 'topChange', final);
    assert.deepEqual(saved(), {query, searches: [query]});
    assert.equal(field, original);
  });
}
