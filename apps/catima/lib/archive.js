// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {inflateSync, strFromU8} = require('fflate');
const {crc32, view} = require('./binary');

const MAX_FILE = 64 * 1024 * 1024;
const MAX_ENTRIES = 10000;

class BackupError extends Error {}
class ProtectedBackup extends BackupError {}

function check(ok, message = 'バックアップが破損しているか形式が異なります。') {
  if (!ok) throw new BackupError(message);
}

// fflateの一括展開ではCRCが照合されない。単一ディスクの通常ZIPから
// 必要な項目だけを選び、各項目の長さとCRCを確認してから返す。
function readZip(bytes, wanted) {
  const data = view(bytes);
  const u16 = pos => data.getUint16(pos, true);
  const u32 = pos => data.getUint32(pos, true);
  const name = (start, size) => strFromU8(bytes.subarray(start, start + size), true);
  const files = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && end >= bytes.length - 65557) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    end--;
  }
  check(end >= 0 && end >= bytes.length - 65557 && u32(end + 4) === 0);
  const count = u16(end + 10);
  check(count <= MAX_ENTRIES && count === u16(end + 8));
  let entry = u32(end + 16);
  const directory = entry;
  check(entry + u32(end + 12) === end);
  let total = 0;
  for (let i = 0; i < count; i++) {
    const start = entry;
    check(start + 46 <= end && u32(start) === 0x02014b50 && u16(start + 34) === 0);
    const length = u16(start + 28);
    entry += 46 + length + u16(start + 30) + u16(start + 32);
    check(entry <= end);
    const path = name(start + 46, length);
    const limit = wanted(path);
    if (!limit) continue;
    check(!files.has(path));
    const flags = u16(start + 8);
    const method = u16(start + 10);
    if (flags & 1) throw new ProtectedBackup('パスワード付きZIPはAndroidのAPKで開いてください。');
    check(method === 0 || method === 8, 'この圧縮形式には対応していません。');
    const size = u32(start + 24);
    const compressed = u32(start + 20);
    total += size;
    check(size > 0 && size <= limit && total <= MAX_FILE, 'バックアップの展開後の容量が大きすぎます。');
    const local = u32(start + 42);
    check(local + 30 <= directory && u32(local) === 0x04034b50);
    check(u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === length);
    const body = local + 30 + length + u16(local + 28);
    check(body + compressed <= directory && name(local + 30, length) === path);
    const chunk = bytes.subarray(body, body + compressed);
    // 1枚の写真を保持するだけで、元のZIP全体がメモリに残らないようにする。
    if (method === 0) check(compressed === size);
    const plain = method === 0 ? new Uint8Array(chunk) : inflateSync(chunk, {out: new Uint8Array(size + 1)});
    check(plain.length === size && crc32(plain) === u32(start + 16));
    files.set(path, plain);
  }
  check(entry === end);
  return files;
}

module.exports = {BackupError, ProtectedBackup, MAX_FILE, MAX_ENTRIES, check, readZip};
