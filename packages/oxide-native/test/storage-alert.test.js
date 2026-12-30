'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const {runInNewContext} = require('node:vm');

for (const [app, entry, read, write] of [
  ['ToDo', '../../../examples/todo/index.js', 'タスクを読み込めません', 'タスクを保存できません'],
  ['メモ', '../scripts/template/notes.js', 'Could not open your note', 'Could not save your note'],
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
    // 再読み込みのたびにアプリだけを評価し直す。
    const api = {};
    runInNewContext(readFileSync(require.resolve('../src/index'), 'utf8'), {
      exports: api,
      require: name => modules[name] ?? {},
    });
    modules['oxide-native'].showStorageError = api.showStorageError;
    const source = readFileSync(require.resolve(entry), 'utf8');
    let dispose;
    function reload() {
      dispose?.();
      dispose = undefined;
      runInNewContext(source, {
        __DEV__: true,
        module: {hot: {accept() {}, dispose(fn) { dispose = fn; }}},
        require: name => modules[name],
      });
    }
    reload();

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

    change('background');
    storage.onError('write');
    reload();
    change('active');
    assert.deepEqual(alerts, [read, write, write], '再読み込み後も保存失敗を通知する');
    change('background');
    storage.onError('write');
    const [previous] = listeners;
    reload();
    storage.onError('read');
    reload();
    storage.onError('read');
    assert.equal(listeners.size, 1, '再読み込み後は最新の警告だけを待機する');
    previous('active');
    assert.deepEqual(alerts, [read, write, write], '取り消した通知が遅れて届いても何も表示しない');
    change('active');
    assert.deepEqual(alerts, [read, write, write, read]);
    assert.equal(listeners.size, 0);
  });
}
