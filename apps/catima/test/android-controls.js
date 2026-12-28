// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');

// 古いAndroidでは、処理が済んでもadbが何も返さず255で終わることがある。
// 繰り返してもファイルを作り直さない操作だけ、1回やり直す。
function documentFiles(shell) {
  function run(...args) {
    try {
      shell(...args);
    } catch (error) {
      if (error.status !== 255 || error.stdout?.length !== 0 || error.stderr?.length !== 0) throw error;
      shell(...args);
    }
  }
  return {
    touch: path => run('touch', '-c', path),
    remove: path => run('rm', '-f', path),
  };
}

// 初回は一覧全体にフォーカスがあり、まだ項目は選ばれていない。
function directionTo(focus, target) {
  if (!focus) return 'DOWN';
  const [left, top, right, bottom] = focus.bounds.match(/-?\d+/g).map(Number);
  if (target.y < top) return 'UP';
  if (target.y >= bottom) return 'DOWN';
  if (target.x < left) return 'LEFT';
  if (target.x >= right) return 'RIGHT';
  return null;
}

function rotationControl(sdk, shell) {
  if (sdk >= 30) {
    try {
      const previous = shell('wm', 'user-rotation').trim().split(/\s+/);
      assert.match(previous.join(' '), /^(free|lock [0-3])$/);
      return {
        lock: rotation => shell('wm', 'user-rotation', 'lock', rotation),
        restore: () => shell('wm', 'user-rotation', ...previous),
      };
    } catch (error) {
      // Android11では回転の読み出しに対応しない。接続エラーはそのまま通知する。
      if (!/Unknown command:\s*user-rotation\b/.test(error.stdout?.toString())) throw error;
    }
  }
  const saved = ['user_rotation', 'accelerometer_rotation'].map(key =>
    [key, shell('settings', 'get', 'system', key).trim()]);
  return {
    lock(rotation) {
      shell('settings', 'put', 'system', 'accelerometer_rotation', '0');
      shell('settings', 'put', 'system', 'user_rotation', rotation);
    },
    restore() {
      for (const [key, value] of saved) {
        if (value === 'null') shell('settings', 'delete', 'system', key);
        else shell('settings', 'put', 'system', key, value);
      }
    },
  };
}

module.exports = {directionTo, documentFiles, rotationControl};
