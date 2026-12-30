// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');

test('Rustの変更を2回反映しても画面は1つで、再作成時に下書きを渡す', () => {
  const entry = readFileSync(require.resolve('../index'), 'utf8');
  let mount, dispose, draft;
  const starts = [];
  const changes = [];
  const events = {addChangeListener: listen, addEventListener: listen};
  let listeners = 0;
  function listen() {
    listeners++;
    return {remove() { listeners--; }};
  }
  const dependencies = {
    'react-native': {
      AppRegistry: {registerRunnable(name, run) { mount = run; }},
      Platform: {OS: 'android'}, AppState: events, Appearance: events,
      Dimensions: events, BackHandler: events, Linking: events,
    },
    'expo-sqlite': {},
    'expo-sqlite/kv-store': {},
    'oxide-native/src/converted': {converted: code => code},
    'oxide-native/src/fabric': {createRenderer() {}},
    './lib/barcode': {},
    './lib/storage': {createStorage() {}},
    './lib/device': {cancelScan() {}, takeShare() {}},
    './lib/presentation': {presentation: () => ({close() {}})},
    './lib/controller': {
      createController(code) {
        return {
          start(previous) { starts.push([code, previous]); },
          replace(next) { changes.push(next); },
          offer() {},
          close() { return draft; },
        };
      },
    },
  };
  function load(code) {
    // Metroは破棄の通知時に引数を渡さない。
    dispose?.();
    dispose = undefined;
    dependencies['./generated/app.mjs'] = code;
    runInNewContext(entry, {
      __DEV__: true,
      module: {hot: {accept() {}, dispose(fn) { dispose = fn; }}},
      require: name => dependencies[name] ?? require('../' + name),
    });
  }
  load(1);
  mount({rootTag: 1});
  draft = '000314159';
  const initial = listeners;
  assert.ok(initial > 0);
  load(2);
  load(3);
  assert.deepEqual(changes, [2, 3]);
  mount({rootTag: 1});
  mount({rootTag: 2});
  assert.deepEqual(starts, [[1, undefined], [3, draft]]);
  assert.equal(listeners, initial);
});
