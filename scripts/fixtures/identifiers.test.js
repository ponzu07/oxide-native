'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

async function open(platform, saved) {
  const app = converted(await import(`../generated/app.mjs?${platform}-${!!saved}`));
  const fields = [];
  let emit;
  const fabric = {
    createNode(tag, name, root, props, handle) {
      if (props.editable) fields.push({name, props, handle});
      return {tag};
    },
    registerEventHandler(handler) { emit = handler; },
    appendChild() {},
    completeRoot() {},
  };
  const renderer = createRenderer((id, phase, value) => {
    assert.equal(phase, 4);
    renderer.render(1, app.change(id, value));
  }, fabric, platform);
  renderer.render(1, saved ? app.restore(saved) : app.start());
  return {
    fields,
    type(index, text) {
      const {handle} = fields[index];
      emit(handle, 'topChange', {text, eventCount: handle.eventCount + 1});
    },
    save: app.save,
  };
}

for (const platform of ['android', 'ios']) {
  test(`${platform}の配布版で同じ入力例の番号欄と店名を個別に復元できる`, async () => {
    const app = await open(platform);
    const number = platform === 'ios' ? 'RCTMultilineTextInputView' : 'AndroidTextInput';
    const name = platform === 'ios' ? 'RCTSinglelineTextInputView' : 'AndroidTextInput';
    assert.deepEqual(app.fields.map(f => f.name), [number, name, number]);
    const id = '000314159';
    for (let i = 1; i <= id.length; i++) app.type(0, id.slice(0, i));
    app.type(1, '本屋📚');
    app.type(2, 'BK-000159');
    const {fields} = await open(platform, app.save());
    assert.equal(fields[0].props.accessibilityLabel, '会員番号');
    assert.equal(fields[2].props.accessibilityLabel, '商品コード');
    assert.deepEqual(fields.map(f => f.props.text), [id, '本屋📚', 'BK-000159']);
  });
}
