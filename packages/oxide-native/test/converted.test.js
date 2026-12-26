'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('../src/converted');

test('文字入力と保存済みのJSONをUTF-8のバイト数で渡す', () => {
  const memory = {buffer: new ArrayBuffer(0)};
  const calls = [];
  function receive(id, length) {
    calls.push([id, Buffer.from(memory.buffer, 4, length).toString()]);
    memory.buffer = new Float64Array([0, 2, 3, 0]).buffer;
    return 3;
  }
  const app = converted({
    memory,
    oxide_input(length) {
      memory.buffer = new ArrayBuffer(4 + length);
      return 4;
    },
    oxide_change: receive,
    oxide_load: (length) => receive(null, length),
    oxide_output: () => 8,
  });

  const text = '牛乳を買う🥛\0';
  const json = JSON.stringify([text]);
  assert.deepEqual([...app.load(json)], [2, 3, 0]);
  assert.deepEqual([...app.change(5, text)], [2, 3, 0]);
  app.change(5, '');
  assert.deepEqual(calls, [[null, json], [5, text], [5, '']]);
});

test('保存するJSONを読み取り、保存が不要なら空文字を返す', () => {
  const json = '{"title":"散歩🐕"}';
  const bytes = Buffer.from(json);
  const memory = {buffer: new ArrayBuffer(0)};
  let pending = true;
  const app = converted({
    memory,
    oxide_store() {
      if (!pending) return 0;
      pending = false;
      memory.buffer = new Uint8Array([0, ...bytes, 0]).buffer;
      return bytes.length;
    },
    oxide_state: () => 1,
  });
  assert.equal(app.store(), json);
  assert.equal(app.store(), '');
});
