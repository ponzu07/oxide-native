'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const {runInNewContext} = require('node:vm');

function openNote() {
  let launch;
  let dispatch;
  let text = '';
  const writes = [];
  const alerts = [];
  const listeners = new Set();
  const AppState = {
    currentState: 'active',
    addEventListener(event, handler) {
      assert.equal(event, 'change');
      listeners.add(handler);
      return {remove: () => listeners.delete(handler)};
    },
  };
  const app = {
    start: () => [1],
    store: () => JSON.stringify(text),
    change(id, value) { text = value; return [4]; },
    event: () => [],
  };
  const modules = {
    'react-native': {
      AppRegistry: {registerRunnable(_, start) { launch = start; }},
      AppState, Platform: {OS: 'ios'}, Alert: {alert: title => alerts.push(title)},
    },
    '../android/specs/NativeOxide': {default: app},
    './fabric': {createRenderer(send) { dispatch = send; return {render() {}}; }},
    './session': require('../src/session'),
    './protocol': require('../src/protocol'),
  };
  const api = {};
  runInNewContext(readFileSync(require.resolve('../src/index'), 'utf8'), {
    __DEV__: false, exports: api, queueMicrotask, require: name => modules[name],
  });
  const storage = {
    key: 'note',
    saveOnEdit: true,
    read: () => writes.at(-1),
    write() { throw new Error('空き容量不足'); },
    onError(action) { api.showStorageError(action, 'メモ'); },
  };
  api.register(null, storage);
  launch({rootTag: 1});
  return {
    storage, writes, alerts,
    edit(value) { dispatch(1, 4, value); },
    recover() { storage.write = json => writes.push(json); },
    change(state) {
      AppState.currentState = state;
      for (const listener of [...listeners]) listener(state);
    },
    warn() { api.showStorageError('別の警告', 'メモ'); },
  };
}

test('復帰時に最後のメモを一度だけ書き直す', () => {
  const note = openNote();
  note.edit('1');
  note.edit('最後📚');
  note.change('background');
  note.recover();
  note.change('inactive');
  assert.deepEqual(note.writes, []);
  note.change('active');
  note.change('active');
  assert.deepEqual(note.writes.map(JSON.parse), ['最後📚']);
  assert.deepEqual(note.alerts, ['write']);
});

test('別の更新があれば復帰時も上書きしない', () => {
  const note = openNote();
  note.edit('書きかけ');
  note.change('background');
  note.recover();
  note.storage.read = () => '"別の更新"';
  note.change('active');
  note.edit('続き');
  assert.deepEqual(note.writes, []);
});

test('裏で失敗した保存が復帰時に成功すれば警告を取り下げる', async () => {
  const note = openNote();
  note.change('background');
  note.edit('メモ');
  note.recover();
  note.change('active');
  await Promise.resolve();
  assert.deepEqual(note.alerts, []);
  assert.deepEqual(note.writes.map(JSON.parse), ['メモ']);
});

test('復帰時も書けなければ警告を一度だけ表示する', async () => {
  const note = openNote();
  note.change('background');
  note.edit('メモ');
  note.change('active');
  await Promise.resolve();
  note.change('background');
  note.change('active');
  await Promise.resolve();
  assert.deepEqual(note.alerts, ['write']);
  assert.deepEqual(note.writes, []);
});

test('保存が復旧しても新しい別の警告は残す', async () => {
  const note = openNote();
  note.change('background');
  note.edit('メモ');
  note.warn();
  note.recover();
  note.change('active');
  await Promise.resolve();
  assert.deepEqual(note.alerts, ['別の警告']);
  assert.deepEqual(note.writes.map(JSON.parse), ['メモ']);
});
