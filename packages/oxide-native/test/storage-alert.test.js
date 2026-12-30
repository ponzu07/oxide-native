'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const {runInNewContext} = require('node:vm');

for (const [app, entry, read, write] of [
  ['ToDo', '../../../examples/todo/index.js', 'タスクを読み込めません', 'タスクを保存できません'],
]) {
  test(app + 'は前面に戻ったときに保存の警告を1回だけ表示する', () => {
    const alerts = [];
    const listeners = new Set();
    const AppState = {
      currentState: 'background',
      addEventListener(event, handler) {
        assert.equal(event, 'change');
        listeners.add(handler);
        return {remove: () => listeners.delete(handler)};
      },
    };
    const change = state => {
      AppState.currentState = state;
      for (const listener of [...listeners]) listener(state);
    };
    let storage;
    const modules = {
      'react-native': {AppState, Alert: {alert: title => alerts.push(title)}},
      'expo-sqlite/kv-store': {default: {}},
      'oxide-native': {register: (_, options) => { storage = options; }},
    };
    runInNewContext(readFileSync(require.resolve(entry), 'utf8'), {
      __DEV__: false,
      require: name => modules[name],
    });

    storage.onError('read');
    storage.onError('read');
    change('inactive');
    assert.deepEqual(alerts, []);
    change('active');
    assert.deepEqual(alerts, [read]);
    assert.equal(listeners.size, 0);
    change('background');
    change('active');
    assert.deepEqual(alerts, [read]);
    storage.onError('write');
    assert.deepEqual(alerts, [read, write]);
    assert.equal(listeners.size, 0);
  });
}
