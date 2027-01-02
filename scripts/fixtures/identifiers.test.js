'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');

async function open(platform, saved) {
  const app = converted(await import(`../generated/app.mjs?${platform}-${!!saved}`));
  const fields = [];
  let reference;
  let clear;
  let presses = 0;
  let emit;
  const fabric = {
    createNode(tag, name, root, props, handle) {
      if (props.editable === false) reference = props;
      if (props.editable) fields.push({name, props, handle});
      if (props.accessibilityRole === 'button') clear = handle;
      return {tag};
    },
    registerEventHandler(handler) { emit = handler; },
    appendChild() {},
    cloneNodeWithNewProps(node) { return node; },
    cloneNodeWithNewChildren(node) { return node; },
    dispatchCommand() {},
    completeRoot() {},
  };
  const renderer = createRenderer((id, phase, value, y) => {
    assert.ok([0, 2, 4, 5].includes(phase));
    if (phase === 2) presses++;
    renderer.render(1, phase === 4 ? app.change(id, value) : app.event(id, phase, value, y));
  }, fabric, platform);
  renderer.render(1, saved ? app.restore(saved) : app.start());
  return {
    fields,
    reference,
    canClear: () => !clear.props.accessibilityState.disabled,
    clear() {
      emit(clear, platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
      return presses;
    },
    type(index, text) {
      const {handle} = fields[index];
      emit(handle, 'topChange', {text, eventCount: handle.eventCount + 1});
    },
    submit(index, event) {
      emit(fields[index].handle, 'topSubmitEditing', event);
    },
    save: app.save,
  };
}

for (const platform of ['android', 'ios']) {
  test(`${platform}の配布版で同じ入力例の番号欄と店名を個別に復元できる`, async () => {
    const app = await open(platform);
    const type = platform === 'ios' ? 'RCTMultilineTextInputView' : 'AndroidTextInput';
    assert.deepEqual(app.fields.map(f => f.name), [type, type, type]);
    if (platform === 'ios') {
      assert.equal(app.fields[0].props.keyboardType, 'numbers-and-punctuation');
      assert.equal(app.fields[1].props.keyboardType, undefined);
      assert.equal(app.fields[1].props.numberOfLines, 1);
      assert.equal(app.fields[1].props.submitBehavior, 'blurAndSubmit');
    }
    const id = '000314159';
    for (let i = 1; i <= id.length; i++) app.type(0, id.slice(0, i));
    app.type(1, '本屋📚');
    const raw = ' bk-000159 ';
    if (platform === 'android') {
      app.type(2, raw);
      assert.equal(app.fields[2].handle.value, ' BK-000159 ');
      app.submit(2, {text: raw});
    } else {
      // 最後の1文字を含む決定通知が編集通知より先に届く場合。
      app.submit(2, {text: raw, eventCount: 1});
    }
    assert.equal(app.fields[2].handle.value, 'BK-000159');
    const {fields, reference} = await open(platform, app.save());
    for (const field of [app.reference, reference]) {
      assert.equal(field.accessibilityLabel, '控え番号');
      assert.equal(field.text, '000012');
      assert.equal(field.accessibilityState.disabled, true);
    }
    assert.equal(fields[0].props.accessibilityLabel, '会員番号');
    assert.equal(fields[2].props.accessibilityLabel, '商品コード');
    assert.deepEqual(fields.map(f => f.props.text), [id, '本屋📚', 'BK-000159']);
  });

  test(`${platform}の配布版で商品コードがあるときだけ消去できる`, async () => {
    const app = await open(platform);
    assert.equal(app.canClear(), false);
    assert.equal(app.clear(), 0);
    for (const count of [1, 2]) {
      app.type(2, 'ab');
      assert.equal(app.canClear(), true);
      assert.equal(app.clear(), count);
      assert.equal(app.fields[2].handle.value, '');
      assert.equal(app.canClear(), false);
      assert.equal(app.clear(), count);
    }
    assert.equal(app.fields.length, 3);
  });
}
