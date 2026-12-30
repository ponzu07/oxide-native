'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');

test('新規アプリでカウントを増減し、再読み込み後にリセットできる', async () => {
  let app = converted(await import('../generated/app.mjs'));
  const count = () => JSON.parse(new TextDecoder().decode(app.save())).count;
  function tap(id, expected) {
    app.event(id, 0, 0, 0);
    app.event(id, 2, 0, 0);
    assert.equal(count(), expected);
  }
  assert.equal(app.start()[0], 1);
  assert.equal(count(), 0);
  tap(5, 1);
  tap(5, 2);
  tap(4, 1);
  const saved = app.save();
  app = converted(await import('../generated/app.mjs?reload'));
  assert.equal(app.restore(saved)[0], 1);
  assert.equal(count(), 1);
  tap(6, 0);
  tap(4, -1);
});
