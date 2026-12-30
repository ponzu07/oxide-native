// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {PNG} = require('pngjs');

// iOSの比較処理と取り込み画面に同じ3枚を渡す。
exports.photoSamples = function () {
  const photo = {width: 16, height: 12, data: Buffer.alloc(16 * 12 * 4, 255)};
  photo.data.set([18, 65, 120, 255]);
  const original = PNG.sync.write(photo, {colorType: 6, deflateLevel: 0});
  const compressed = PNG.sync.write(photo, {colorType: 2, deflateLevel: 9});
  photo.data[photo.data.length - 4] = 254;
  const changed = PNG.sync.write(photo, {colorType: 2, deflateLevel: 9});
  return {original, compressed, changed};
};
