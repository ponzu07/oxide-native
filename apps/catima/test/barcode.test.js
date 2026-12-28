'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readBarcodes} = require('zxing-wasm/reader');
const {barcodePng} = require('../lib/barcode');
const {decode, examples} = require('./decode');

async function read(card) {
  const {uri, width, height} = barcodePng(card);
  assert.match(uri, /^data:image\/png;base64,/);
  const png = Buffer.from(uri.split(',')[1], 'base64');
  assert.equal(png.readUInt32BE(16), width);
  assert.equal(png.readUInt32BE(20), height);
  const codes = await decode(png);
  assert.equal(codes.length, 1);
  return codes[0];
}

for (const {type, value, format, text} of examples) {
  test(type + 'のPNGから元の値を読み取れる', async () => {
    const code = await read({barcodetype: type, cardid: value});
    assert.equal(code.format.toUpperCase(), format);
    assert.equal(code.text, text);
  });
}

test('Code 39は同じバーの並びを標準で+X、拡張でxと読み取る', async () => {
  const png = cardid => barcodePng({barcodetype: 'CODE_39', cardid}).uri;
  const uri = png('DAN+X');
  assert.equal(png('DANx'), uri);
  const image = Buffer.from(uri.split(',')[1], 'base64');
  for (const [format, value] of [
    ['Code39Std', 'DAN+X'],
    ['Code39Ext', 'DANx'],
  ]) {
    const results = await readBarcodes(image, {formats: [format], textMode: 'Plain'});
    assert.deepEqual(results.map(code => code.text), [value]);
  }
});

test('Codabarは開始・終了記号の別表記、小文字、省略を受け付ける', async () => {
  const png = cardid => barcodePng({barcodetype: 'CODABAR', cardid}).uri;
  for (const [input, expected] of [
    ['T0012N', 'A0012B'],
    ['*0012E', 'C0012D'],
    ['b0012c', 'B0012C'],
    ['0012', 'A0012A'],
  ]) {
    assert.equal(png(input), png(expected));
  }
  for (const value of ['A0012T', 'C0012', '0012N', '0123XYZ']) assert.throws(() => png(value));
});

test('表示番号と異なる値を制御文字に変換せずUTF-8で表す', async () => {
  for (const barcodetype of ['AZTEC', 'DATA_MATRIX', 'PDF_417', 'QR_CODE']) {
    const card = {cardid: '00123', barcodeid: '会員^FNC1番号', barcodeencoding: 'UTF-8', barcodetype};
    assert.equal((await read(card)).text, card.barcodeid);
  }
});

test('ISO-8859-1は1文字を1バイトに変換し、範囲外の文字は拒否する', async () => {
  const card = {cardid: 'Café', barcodetype: 'QR_CODE', barcodeencoding: 'ISO-8859-1'};
  assert.deepEqual(Array.from((await read(card)).bytes), [67, 97, 102, 233]);
  assert.throws(() => barcodePng({...card, cardid: '会員'}), /UTF-8/);
});

test('未対応形式、不正な桁やチェック数字、空の値、過大な値を拒否する', () => {
  for (const [barcodetype, cardid] of [
    ['UNKNOWN', '123'],
    ['EAN_13', '4006381333932'],
    ['EAN_8', '9638507'],
    ['UPC_A', '036000291453'],
    ['UPC_E', '04252610'],
    ['ITF', '12345'],
    ['CODE_128', ''],
    ['QR_CODE', 'x'.repeat(2049)],
    ['CODE_128', 'x'.repeat(81)],
  ]) {
    assert.throws(() => barcodePng({barcodetype, cardid}), /[ぁ-ん]/);
  }
});
