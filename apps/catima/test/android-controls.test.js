// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {directionTo, documentFiles, rotationControl} = require('./android-controls');

test('adbが無出力で255を返したら、見本の時刻更新と削除だけを1回やり直す', () => {
  const path = '/sdcard/Download/sample.png';
  const calls = [];
  const empty = {status: 255, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0)};
  const files = documentFiles((...args) => {
    calls.push(args);
    if (calls.length % 2) throw Object.assign(new Error('adb'), empty);
  });
  files.touch(path);
  files.remove(path);
  assert.deepEqual(calls, [
    ['touch', '-c', path], ['touch', '-c', path],
    ['rm', '-f', path], ['rm', '-f', path],
  ]);

  for (const [changes, attempts] of [
    [{}, 2], [{status: 1}, 1], [{stderr: 'device offline'}, 1], [{stdout: 'error'}, 1],
  ]) {
    let count = 0;
    const failure = Object.assign(new Error('adb'), empty, changes);
    const broken = documentFiles(() => { count++; throw failure; });
    assert.throws(() => broken.touch(path), error => error === failure);
    assert.equal(count, attempts);
  }
});

test('ファイル選択のグリッド内で対象に移動し、選択済みなら止まる', () => {
  const cell = {bounds: '[29,324][267,631]'};
  const title = {x: 167, y: 582};
  assert.equal(directionTo(null, title), 'DOWN');
  assert.equal(directionTo(cell, title), null);
  assert.equal(directionTo(cell, {x: 29, y: 324}), null);
  assert.equal(directionTo(cell, {x: 267, y: 582}), 'RIGHT');
  assert.equal(directionTo(cell, {x: 0, y: 582}), 'LEFT');
  assert.equal(directionTo(cell, {x: 167, y: 631}), 'DOWN');
  assert.equal(directionTo(cell, {x: 167, y: 12}), 'UP');
});

test('Android7と11の仮想端末では回転の初期値と未設定を区別して戻す', () => {
  for (const sdk of [24, 30]) {
    const original = {accelerometer_rotation: '1'};
    if (sdk === 30) original.user_rotation = '0';
    const state = {...original};
    const control = rotationControl(sdk, (cmd, op, table, key, value) => {
      if (cmd === 'wm') {
        assert.equal(sdk, 30);
        assert.equal(op, 'user-rotation');
        throw Object.assign(new Error(), {stdout: Buffer.from('Unknown command: user-rotation\n')});
      }
      assert.equal(cmd, 'settings');
      assert.equal(table, 'system');
      if (op === 'get') return state[key] ?? 'null\n';
      if (op === 'delete') delete state[key];
      else state[key] = String(value);
    });
    control.lock(1);
    assert.deepEqual(state, {accelerometer_rotation: '0', user_rotation: '1'});
    control.restore();
    assert.deepEqual(state, original);
  }
});

test('回転の固定、自動回転のどちらでもテスト前の向きに戻す', () => {
  for (const initial of ['free', 'lock 3']) {
    const log = [];
    const control = rotationControl(36, (...args) => {
      log.push(args.join(' '));
      return initial + '\n';
    });
    control.lock(1);
    control.restore();
    assert.deepEqual(log, ['wm user-rotation', 'wm user-rotation lock 1', 'wm user-rotation ' + initial]);
  }
});

test('回転の取得中に接続が切れたり応答が不明な場合は設定を変更しない', () => {
  const offline = new Error('device offline');
  assert.throws(() => rotationControl(30, () => { throw offline; }), error => error === offline);
  assert.throws(() => rotationControl(36, () => 'unknown'), assert.AssertionError);
});
