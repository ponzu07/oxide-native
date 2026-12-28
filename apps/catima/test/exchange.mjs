// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {PNG} from 'pngjs';
import {examples} from './decode.js';
import {barcodePng} from '../lib/barcode.js';
import {photoKey} from '../lib/photos.js';
import {decodeBackup, encodeBackup} from '../lib/transfer.js';

const [command, file] = process.argv.slice(2);
if (!file || !['make', 'verify'].includes(command)) {
  throw new Error('node test/exchange.mjs make|verify FILE.zip');
}

// 同梱の8枚に未使用のバーコード形式と、番号だけの保管済みカードを加える。
const load = name => readFileSync(new URL(name, import.meta.url));
const wallet = decodeBackup(load('./demo.csv'));
const photos = new Map();
const register = bytes => {
  const key = photoKey(bytes);
  photos.set(key, bytes);
  return key;
};
const barcode = (type, code) =>
  Buffer.from(barcodePng({barcodetype: type, cardid: code}).uri.split(',')[1], 'base64');
const seed = wallet.cards[0];
for (const {type, value} of examples) {
  if (wallet.cards.some(card => card.barcodetype === type)) continue;
  wallet.cards.push({
    ...seed,
    id: wallet.cards.length + 1,
    store: type,
    cardid: value,
    barcodetype: type,
    groups: [],
    note: '',
    starstatus: false,
    balance: '0',
  });
}
Object.assign(seed, {
  note: '読書, "ポイント"\n2階のカウンター',
  balance: '1234.50',
  balancetype: 'USD',
  validfrom: '2026-04-01',
  validfrom_ms: Date.parse('2026-04-01T12:34:56.789Z'),
  expiry: '2031-07-10',
  expiry_ms: Date.parse('2031-07-10T22:34:56.123Z'),
  lastused: 1625000001,
  groups: ['買い物', 'おでかけ'],
  photos: {
    front: register(load('./camera.png')),
    back: register(barcode('CODE_128', 'OX-314159')),
    icon: register(barcode('QR_CODE', 'ICON-100')),
  },
});
const codabar = wallet.cards.find(card => card.barcodetype === 'CODABAR');
codabar.barcodeid = codabar.cardid;
codabar.cardid = '123456';
wallet.cards.push({
  ...wallet.cards[2],
  id: wallet.cards.length + 1,
  store: '保管, "会員証"',
  barcodetype: '',
  barcodeencoding: 'ISO-8859-1',
  cardid: '000008970',
  archive: true,
  groups: [],
  balance: '0',
});

// 端末内のIDと表示順を除いて照合する。本家が再圧縮したPNGは画素で比べる。
function canonical({cards, groups}, images) {
  const rows = cards.map(({id, groups, photos = {}, ...fields}) => {
    const pixels = {};
    for (const [side, key] of Object.entries(photos)) {
      const {width, height, data} = PNG.sync.read(Buffer.from(images.get(key)));
      pixels[side] = {width, height, data};
    }
    return {...fields, groups: [...groups].sort(), pixels};
  });
  rows.sort((a, b) => a.store.localeCompare(b.store));
  return {cards: rows, groups: [...groups].sort()};
}

if (command === 'make') {
  const bytes = encodeBackup(wallet, key => photos.get(key));
  writeFileSync(file, bytes, {flag: 'wx'});
  console.log('13形式とバーコードなしの14枚、3グループ、画像3枚を作成');
} else {
  const images = new Map();
  const actual = decodeBackup(readFileSync(file), images);
  const expected = canonical(wallet, photos);
  const received = canonical(actual, images);
  assert.deepEqual(received.groups, expected.groups);
  assert.equal(received.cards.length, expected.cards.length);
  for (const [i, card] of received.cards.entries()) {
    const {pixels, ...data} = card;
    const {pixels: wanted, ...fields} = expected.cards[i];
    assert.deepEqual(data, fields, 'カードの不一致 ' + fields.store);
    assert.deepEqual(Object.keys(pixels).sort(), Object.keys(wanted).sort());
    for (const [side, photo] of Object.entries(pixels)) {
      const source = wanted[side];
      assert.equal(photo.width, source.width);
      assert.equal(photo.height, source.height);
      assert.ok(photo.data.equals(source.data), '画素の不一致 ' + side);
    }
  }
  console.log('14枚の内容、3グループと所属、3枚の全画素が一致');
}
