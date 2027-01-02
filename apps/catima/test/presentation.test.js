// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const {runInNewContext} = require('node:vm');
const {boot} = require('./harness');

function display(platform) {
  const listen = () => ({remove() {}});
  const native = {
    AppState: {addEventListener: listen},
    Dimensions: {addEventListener: listen, get: () => ({width: 390, height: 844})},
    Platform: {OS: platform},
    StatusBar: {setBarStyle() {}},
  };
  const exports = {};
  runInNewContext(readFileSync(require.resolve('../lib/presentation'), 'utf8'), {
    exports,
    require: name => name === 'react-native' ? native : name === './lighting' ? require('../lib/lighting') : {},
  });
  return exports.presentation;
}

test('iPhoneで保存した長いメモを開くと、最初の配置後にスクロールできる', async t => {
  const db = {};
  const first = await boot(db, undefined, {}, 'ios');
  const memo = '先頭📚\n\n' + '続き\n'.repeat(18) + '末尾';
  first.tap('＋ カードを追加');
  first.type('店名', 'Library');
  first.type('会員番号', '000314159');
  first.type('メモ', memo);
  first.tap('保存');
  first.close();

  const changes = [];
  let field, emit;
  const app = await boot(db, undefined, {}, 'ios', undefined, fabric => {
    const scene = display('ios')({
      ...fabric,
      createNode(...args) {
        const node = fabric.createNode(...args);
        if (node.props.multiline && node.props.text === memo) field = node;
        return node;
      },
      registerEventHandler(handler) { fabric.registerEventHandler(handler); emit = handler; },
      setNativeProps(node, props) { changes.push({node, props}); },
    });
    t.after(() => scene.close());
    return scene.manager;
  });
  app.tap('Library');
  app.tap('編集');
  assert.equal(field.props.scrollEnabled, false);
  assert.equal(field.props.onLayout, true);
  emit(field.handle, 'topLayout', {});
  emit(field.handle, 'topLayout', {});
  assert.equal(changes.length, 1);
  assert.equal(changes[0].node, field);
  assert.equal(changes[0].props.scrollEnabled, true);
  assert.equal(changes[0].props.onLayout, false);
  app.close();
});

test('iPhoneで会員番号から進むと、隠れたバーコード欄の下端までスクロールする', async t => {
  const positions = [];
  const app = await boot({largeText: true}, undefined, {}, 'ios', undefined, fabric => {
    const scene = display('ios')({
      ...fabric,
      measure(node, done) {
        const [top, height] = node.name === 'RCTScrollView' ? [69, 432]
          : node.name === 'RCTScrollContentView' ? [69, 1100]
          : node.props.accessibilityLabel === '会員番号' ? [280, 65] : [671, 65];
        done(0, 0, 374, height, 14, top);
      },
      dispatchCommand(node, command, args) {
        if (command === 'scrollTo') positions.push([node.name, ...args]);
        fabric.dispatchCommand(node, command, args);
      },
    });
    t.after(() => scene.close());
    return scene.manager;
  });
  t.after(() => app.close());
  t.mock.timers.enable({apis: ['setTimeout']});
  app.tap('＋ カードを追加');
  app.focus('会員番号');
  app.type('会員番号', '000314159');
  t.mock.timers.tick(100);
  assert.deepEqual(positions, []);
  assert.equal(app.enter('会員番号'), 'バーコードの値');
  app.focus('会員番号', false);
  app.focus('バーコードの値');
  t.mock.timers.tick(100);
  assert.deepEqual(positions, [['RCTScrollView', 0, 235, false]]);
});
