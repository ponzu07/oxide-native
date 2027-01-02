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
      Dimensions: events, BackHandler: events, Linking: events, Keyboard: {addListener: listen},
    },
    'expo-sqlite': {},
    'expo-sqlite/kv-store': {},
    'oxide-native/src/converted': {converted: code => code},
    'oxide-native/src/fabric': {createRenderer: () => ({})},
    './lib/barcode': {},
    './lib/storage': {createStorage() {}},
    './lib/device': {cancelScan() {}, takeShare() {}},
    './lib/presentation': {presentation: () => ({close() {}})},
    './lib/controller': {
      createController(code) {
        return {
          start(previous) { starts.push([code, previous]); },
          replace(next, accept) {
            changes.push(next);
            if (next !== 'failed') accept();
          },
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
  load('failed');
  assert.deepEqual(changes, [2, 3, 'failed']);
  mount({rootTag: 1});
  mount({rootTag: 2});
  assert.deepEqual(starts, [[1, undefined], [3, draft]]);
  assert.equal(listeners, initial);
});

for (const [os, dev] of [['android', true], ['android', false], ['ios', true], ['ios', false]]) {
  test(os + (dev ? 'のExpo Go' : 'の通常版') + 'でキーボードの高さと回転に合わせて操作欄を戻す', () => {
    const events = new Map();
    const listen = (name, fn) => {
      events.set(name, fn);
      return {remove: () => events.delete(name)};
    };
    const extra = {addChangeListener: fn => listen('appearance', fn), addEventListener: listen};
    const ios = os === 'ios';
    let dimensions = {width: 840, height: 390, fontScale: 1};
    let screen, display;
    const boundaries = [];
    const dependencies = {
      'react-native': {
        Platform: {OS: os}, AppState: extra, BackHandler: extra, Linking: extra,
        Appearance: {...extra, getColorScheme: () => 'light'},
        Dimensions: {get: () => dimensions, addEventListener: (_, fn) => listen('resize', fn)},
        Keyboard: {addListener: listen, metrics: () => ({height: 220, screenY: 170})},
      },
      'expo-sqlite': {}, 'expo-sqlite/kv-store': {}, './lib/barcode': {},
      'oxide-native/src/converted': {converted() {}},
      './generated/app.mjs': {}, 'oxide-native/android/specs/NativeOxide': {},
      'oxide-native/src/fabric': {createRenderer: () => ({
        fitKeyboard: (root, height) => boundaries.push([root, height]),
      })},
      './lib/storage': {createStorage() {}},
      './lib/device': {takeShare() {}, cancelScan() {}, listenForDocuments() {}},
      './lib/presentation': {presentation: () => ({close() {}})},
      './lib/register': {register: (_registry, _engine, start) => { screen = start(11); }},
      './lib/controller': {createController(_engine, adapter) {
        const refresh = () => { display = adapter.displaySettings(); };
        return {start: refresh, offer() {}, refresh, close() {}};
      }},
    };
    runInNewContext(readFileSync(require.resolve('../index'), 'utf8'), {
      __DEV__: dev, module: {}, require: name => dependencies[name],
    });
    assert.equal(display.search_only, true);
    const move = height => events.get('keyboardDidChangeFrame')?.({
      endCoordinates: {height, screenY: dimensions.height - height},
    });
    if (ios) {
      move(60);
      assert.equal(display.search_only, false);
      move(245);
      assert.equal(display.search_only, true);
      assert.deepEqual(boundaries.splice(0), [[11, 170], [11, 330], [11, 145]]);
    } else {
      assert.ok(!events.has('keyboardDidChangeFrame'));
    }
    dimensions = {width: 390, height: 840};
    events.get('resize')();
    assert.equal(display.search_only, false);
    dimensions = {width: 1150, height: 720};
    events.get('resize')();
    assert.equal(display.search_only, false);
    dimensions = {width: 840, height: 500, fontScale: 2};
    events.get('resize')();
    assert.equal(display.search_only, true);
    const key = ios ? 'keyboardWill' : 'keyboardDid';
    events.get(key + 'Hide')();
    move(260);
    assert.equal(display.search_only, false);
    events.get(key + 'Show')({endCoordinates: {height: 220, screenY: 276}});
    assert.equal(display.search_only, true);
    assert.deepEqual(boundaries, !ios && dev ? [] : [[11, null], [11, ios ? 276 : 280]]);
    dimensions = {width: 320, height: 711, fontScale: 2};
    events.get('resize')();
    assert.equal(display.wide, false);
    assert.equal(display.large_text, true);
    assert.equal(display.search_only, true);
    events.get(key + 'Hide')();
    assert.equal(display.large_text, true);
    assert.equal(display.search_only, false);
    dimensions = {width: 360, height: 800, fontScale: 1.4};
    events.get('resize')();
    assert.equal(display.large_text, false);
    screen.close();
    assert.equal(events.size, 0);
  });
}
