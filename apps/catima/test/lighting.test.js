// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {lighting} = require('../lib/lighting');

function setup(t, {system = false, noLock = false, noLight = false} = {}) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const events = [];
  const brightness = {
    isUsingSystemBrightnessAsync: async () => system,
    getBrightnessAsync: async () => {
      if (noLight) throw new Error();
      return 0.4;
    },
    setBrightnessAsync: async n => events.push(n),
    restoreSystemBrightnessAsync: async () => events.push('system'),
  };
  const awake = {
    activateKeepAwakeAsync: async () => {
      if (noLock) throw new Error();
      events.push('start');
    },
    deactivateKeepAwake: async () => {
      if (noLock) throw new Error();
      events.push('end');
    },
  };
  return {set: lighting(brightness, awake), events};
}

test('再描画しても提示から5分でスリープ抑制を解除し、端末の自動調光に戻す', async t => {
  const {set, events} = setup(t, {system: true});
  await set(true);
  t.mock.timers.tick(299999);
  await set(true);
  assert.deepEqual(events, ['start', 1]);
  t.mock.timers.tick(1);
  await set(true);
  assert.deepEqual(events, ['start', 1, 'end', 'system']);
  await set(false);
  assert.equal(events.length, 4);
  await set(true);
  assert.deepEqual(events.slice(4), ['start', 1]);
  await set(false);
});

test('素早い開閉とバックグラウンド移行後も元の明るさに戻し、古いタイマーを解除する', async t => {
  const {set, events} = setup(t);
  set(true);
  t.mock.timers.tick(5000);
  set(false);
  await set(true);
  t.mock.timers.tick(295000);
  await set(true);
  assert.deepEqual(events, ['start', 1, 'end', 0.4, 'start', 1]);
  await set(false);
  t.mock.timers.tick(600000);
  await set(false);
  assert.deepEqual(events.slice(6), ['end', 0.4]);
});

test('スリープ制御か輝度調整が使えなくても、もう一方を復元する', async t => {
  const {set, events} = setup(t, {noLock: true});
  await set(true);
  await set(false);
  assert.deepEqual(events, [1, 0.4]);
});

test('輝度を取得できない端末ではスリープだけ制御する', async t => {
  const {set, events} = setup(t, {noLight: true});
  await set(true);
  await set(false);
  assert.deepEqual(events, ['start', 'end']);
});
