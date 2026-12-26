'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');

test('変換後のJSでも値を引き継ぎ、数字だけを更新する', async () => {
  const app = converted(await import('../generated/app.mjs'));
  const initial = [...app.start()];
  assert.equal(initial[0], 1);
  assert.equal(app.event(5, 0, 24, 12).length, 0);
  assert.deepEqual([...app.event(5, 2, 24, 12)], [2, 2, 1, 49]);

  const saved = app.save();
  assert.equal(Buffer.from(saved).toString(), '{"count":1}');
  const replacement = converted(await import('../generated/app.mjs?reload'));
  initial[13] = 49;
  assert.deepEqual([...replacement.restore(saved)], initial);
  replacement.event(4, 0, 24, 12);
  assert.deepEqual([...replacement.event(4, 2, 24, 12)], [2, 2, 1, 48]);
});
