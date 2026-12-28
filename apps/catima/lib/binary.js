// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {sha256} = require('@noble/hashes/sha2.js');
const {bytesToHex} = require('@noble/hashes/utils.js');

let checks;
exports.setNativeChecks = native => {
  checks = native;
};

exports.digest = data => bytesToHex(checks?.photoDigest ? checks.photoDigest(data) : sha256(data));

// ZIPとPNGの格納値と照合し、読み取れたデータの破損も検出する。
const table = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let value = i;
  for (let j = 0; j < 8; j++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  table[i] = value;
}

exports.crc32 = function crc32(data) {
  if (checks?.crc32 && data.length >= 4096) return checks.crc32(data);
  let crc = -1;
  for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 255];
  return ~crc >>> 0;
};

exports.view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
