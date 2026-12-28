// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {sharedCards} = require('./transfer');
const {DeviceError} = require('./scan');
const {MAX_FILE} = require('./archive');

const backups = new Set([
  'application/zip',
  'text/csv',
  'text/comma-separated-values',
  'application/json',
  'application/vnd.apple.pkpass',
  'application/vnd-com.apple.pkpass',
]);

function checkAndroidDocument({uri, size}, kind) {
  if (typeof uri !== 'string' || !/^content:\/\/[^/]+\/.+/.test(uri)) {
    throw new DeviceError('端末のファイルを選んでください。');
  }
  // サイズが取得できた場合はコピー前にも判定する。実際の読み込み時にも上限を設ける。
  if (kind === 'import') {
    if (size > MAX_FILE) throw new DeviceError('64MB以下のバックアップを選んでください。');
  } else if (size > 32 * 1024 * 1024) {
    throw new DeviceError('32MB以下のファイルを選んでください。');
  }
}

function incoming(payloads) {
  if (!payloads.length) return;
  const files = payloads.filter(p => p.shareType !== 'text' && p.shareType !== 'url');
  if (!files.length) return sharedCards(payloads.map(p => p.value).join('\n'));
  if (files.length !== 1) throw new DeviceError('ファイルは1つずつ共有してください。');

  // 添付ファイルがあるとき、本文のURLは開かない。
  const {value, mimeType} = files[0];
  const type = mimeType?.split(';')[0].trim().toLowerCase();
  let kind;
  if (type?.startsWith('image/')) kind = 'image';
  else if (type === 'application/pdf') kind = 'pdf';
  else if (backups.has(type)) kind = 'import';
  else throw new DeviceError('このファイル形式には対応していません。');
  checkAndroidDocument({uri: value}, kind);
  return {type: 'File', kind, uri: value};
}

module.exports = {incoming, checkAndroidDocument};
