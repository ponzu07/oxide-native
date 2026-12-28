// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {fromFile, scanned} = require('../lib/scan');
const {shareUrl} = require('../lib/transfer');

test('複数ページの同じ番号は1件にまとめ、形式の違う候補は区別する', () => {
  const qr = {type: 'QR_CODE', data: '002345', page: '2'};
  const ean = {type: 'CODE_128', data: '002345', page: '5'};
  const selected = fromFile([qr, {...qr, page: '4'}, ean]);
  assert.equal(selected.type, 'Candidates');
  assert.deepEqual(selected.entries, [
    {format: 'QR_CODE', value: '002345', page: 2},
    {format: 'CODE_128', value: '002345', page: 5},
  ]);
  assert.deepEqual(fromFile([qr, qr]), {type: 'Scanned', format: 'QR_CODE', value: '002345'});
});

test('画像の共有リンクは選択するまで取り込まない', () => {
  const data = shareUrl({store: '映画館', note: '', cardid: '007', barcodetype: 'QR_CODE'});
  const choice = fromFile([
    {type: 'qr', data},
    {type: 'qr', data: '001'},
  ]);
  assert.equal(choice.entries[0].card.store, '映画館');
  assert.equal(choice.entries[0].card.cardid, '007');
  assert.equal(choice.entries[1].value, '001');
  assert.throws(() => fromFile([]), /バーコード/);
  assert.throws(() => fromFile([], true), /QR/);
});

test('読取時の元の値とiOSでのUPC-A、Androidの数値形式を扱う', () => {
  assert.deepEqual(scanned({type: 256, raw: '001', data: '1'}), {
    type: 'Scanned',
    value: '001',
    format: 'QR_CODE',
  });
  assert.equal(scanned({type: 'VNBarcodeSymbologyEAN13', data: '036000291452'}).format, 'UPC_A');
  assert.equal(scanned({type: 'itf14', data: '020240'}).format, 'ITF');
  assert.throws(() => scanned({type: 'other', data: 'x'}));
  assert.throws(() => scanned({type: 'qr', data: ''}));
});
