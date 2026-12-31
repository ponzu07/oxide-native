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
