// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {fromByteArray} = require('base64-js');
const {crc32, digest, view} = require('./binary');
const {check} = require('./archive');

const MAX_PHOTO = 12 * 1024 * 1024;
const SIDES = ['front', 'back', 'icon'];

function dimensions(bytes) {
  const message = 'カード画像が破損しているか、PNG以外の形式です。';
  check(bytes instanceof Uint8Array && bytes.length >= 45, message);
  check(bytes.length <= MAX_PHOTO, '画像は1枚12MB以下にしてください。');
  const data = view(bytes);
  check(data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a, message);
  check(data.getUint32(8) === 13 && data.getUint32(12) === 0x49484452, message);
  const width = data.getUint32(16);
  const height = data.getUint32(20);
  check(
    width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216,
    '画像の解像度が大きすぎます。',
  );
  let pixels = false;
  for (let at = 8; at + 12 <= bytes.length; ) {
    const end = at + 8 + data.getUint32(at);
    check(end + 4 <= bytes.length && crc32(bytes.subarray(at + 4, end)) === data.getUint32(end), message);
    const type = data.getUint32(at + 4);
    if (type === 0x49444154 && end > at + 8) pixels = true;
    if (type === 0x49454e44) {
      check(pixels && end === at + 8 && end + 4 === bytes.length, message);
      return {width, height};
    }
    at = end + 4;
  }
  check(false, message);
}

function photoKey(bytes) {
  dimensions(bytes);
  return digest(bytes);
}

function photoSource(bytes) {
  const size = dimensions(bytes);
  return {uri: 'data:image/png;base64,' + fromByteArray(bytes), ...size};
}

function photoKeys(cards) {
  const keys = new Set();
  for (const card of cards) {
    for (const [side, key] of Object.entries(card.photos ?? {})) {
      check(SIDES.includes(side) && typeof key === 'string' && /^[a-f0-9]{64}$/.test(key));
      keys.add(key);
    }
  }
  return keys;
}

module.exports = {MAX_PHOTO, SIDES, photoKey, photoKeys, photoSource};
