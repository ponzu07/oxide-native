// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {parseShareUrl} = require('./transfer');

const incoming = card => ({type: 'Incoming', data: {cards: [card], groups: []}});
class DeviceError extends Error {}

// Expoの形式名、AndroidのML Kit定数、Catimaの形式名。
const formats = [
  ['code128', 1, 'CODE_128'],
  ['code39', 2, 'CODE_39'],
  ['code93', 4, 'CODE_93'],
  ['codabar', 8, 'CODABAR'],
  ['datamatrix', 16, 'DATA_MATRIX'],
  ['ean13', 32, 'EAN_13'],
  ['ean8', 64, 'EAN_8'],
  ['itf14', 128, 'ITF'],
  ['qr', 256, 'QR_CODE'],
  ['upc_a', 512, 'UPC_A'],
  ['upc_e', 1024, 'UPC_E'],
  ['pdf417', 2048, 'PDF_417'],
  ['aztec', 4096, 'AZTEC'],
];
const barcodeTypes = formats.map(([name]) => name);

function scanned(result) {
  // Androidのdataは表示用に加工される場合がある。
  const value = result.raw || result.data;
  if (!value || typeof value !== 'string') throw new DeviceError('コードの内容を読み取れません。');
  if (/^https?:\/\//.test(value)) {
    try {
      return incoming(parseShareUrl(value));
    } catch {
      // 共有リンク以外のURLも通常のコードとして保存できる。
    }
  }
  const type = String(result.type)
    .toLowerCase()
    .replace(/^vnbarcodesymbology/, '')
    .replace(/[-_]/g, '');
  const match = formats.find(
    ([name, code, format]) =>
      format === result.type || name.replace('_', '') === type || String(code) === type,
  );
  if (!match) throw new DeviceError('未対応のバーコード形式です。');
  // iOSのExpoはUPC-AをEAN-13として返し、先頭の0を除く。
  const format = match[2] === 'EAN_13' && value.length === 12 ? 'UPC_A' : match[2];
  return {type: 'Scanned', value, format};
}

function fromFile(results, qrOnly = false) {
  if (!results.length) {
    throw new DeviceError(
      qrOnly
        ? 'QRコードが見つかりません。iOSのExpo Goで画像から読み取れるのはQRコードだけです。'
        : 'バーコードが見つかりません。コードがはっきり写ったファイルを選んでください。',
    );
  }
  const unique = new Map();
  for (const result of results) {
    const item = scanned(result);
    const key = JSON.stringify(item);
    if (unique.has(key)) continue;
    const page = result.page ? Number(result.page) : 0;
    unique.set(key, {item, page});
  }
  if (unique.size === 1) return unique.values().next().value.item;
  if (unique.size > 32) throw new DeviceError('1つのファイルから選べるコードは32件までです。');
  const entries = Array.from(unique.values(), ({item, page}) => {
    if (item.type === 'Incoming') {
      const card = item.data.cards[0];
      return {page, card, format: 'Catima', value: card.store};
    }
    return {page, format: item.format, value: item.value};
  });
  return {type: 'Candidates', entries};
}

module.exports = {DeviceError, barcodeTypes, fromFile, scanned};
