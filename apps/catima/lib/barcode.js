'use strict';

// rawは描画処理を呼ばず、バーの幅または白黒のマスを返す。
const {raw} = require('bwip-js/browser');
const {fromByteArray} = require('base64-js');
const {strToU8, zlibSync} = require('fflate');
const {crc32} = require('./binary');

const symbols = {
  AZTEC: 'azteccode',
  CODABAR: 'rationalizedCodabar',
  CODE_39: 'code39',
  CODE_93: 'code93ext',
  CODE_128: 'code128',
  DATA_MATRIX: 'datamatrix',
  EAN_8: 'ean8',
  EAN_13: 'ean13',
  ITF: 'interleaved2of5',
  PDF_417: 'pdf417',
  QR_CODE: 'qrcode',
  UPC_A: 'upca',
  UPC_E: 'upce',
};
const retailLengths = {EAN_8: 8, EAN_13: 13, UPC_A: 12, UPC_E: 8};
const matrixCodes = new Set(['AZTEC', 'DATA_MATRIX', 'PDF_417', 'QR_CODE']);

function codabar(value) {
  if (/^[0-9$:/+.-]+$/.test(value)) return 'A' + value + 'A';
  // 本家のZXingと同じ対応で別表記の開始・終了記号を扱う。
  const code = value.toUpperCase();
  if (/^[ABCD][0-9$:/+.-]+[ABCD]$/.test(code)) return code;
  if (/^[TN*E][0-9$:/+.-]+[TN*E]$/.test(code)) return code.replace(/[TN*E]/g, c => 'ABCD'['TN*E'.indexOf(c)]);
  throw new Error('Codabarの開始・終了記号は両端をAからD、またはT・N・*・Eで揃えてください。');
}

function encode(card) {
  const type = card.barcodetype;
  const value = card.barcodeid || card.cardid;
  if (!Object.prototype.hasOwnProperty.call(symbols, type))
    throw new Error('このバーコード形式には対応していません。');
  if (typeof value !== 'string' || !value) throw new Error('バーコードの値を入力してください。');
  const matrix = matrixCodes.has(type);
  const limit = matrix ? 2048 : 80;
  if (value.length > limit) throw new Error('バーコードの値が長すぎます。');
  const digits = retailLengths[type];
  // ライブラリが自動で補う桁も明示的に入力させ、別の番号が表示されるのを防ぐ。
  if (digits && (value.length !== digits || /\D/.test(value))) {
    throw new Error(`チェック数字を含めて${digits}桁の数字を入力してください。`);
  }
  if (type === 'ITF' && (value.length % 2 || /\D/.test(value))) {
    throw new Error('ITFには偶数桁の数字を入力してください。');
  }

  const opts = {bcid: symbols[type], text: value, binarytext: true};
  if (type === 'CODABAR') opts.text = codabar(value);
  if (type === 'CODE_39' && /[^A-Z0-9 .$\/+%-]/.test(value)) opts.bcid = 'code39ext';
  if (type === 'CODE_93') opts.includecheck = true;
  if (/[^\x00-\x7F]/.test(value)) {
    if (!matrix) throw new Error('この形式では半角英数字と対応する記号を使用してください。');
    if (card.barcodeencoding === 'ISO-8859-1') {
      if (/[^\x00-\xFF]/.test(value)) throw new Error('この文字にはUTF-8を選択してください。');
    } else {
      if (card.barcodeencoding && card.barcodeencoding !== 'UTF-8')
        throw new Error('未対応の文字コードです。');
      const bytes = strToU8(value);
      if (bytes.length > limit) throw new Error('バーコードの値が長すぎます。');
      // ECIでUTF-8を指定する。入力中の「^」は制御文字として解釈させない。
      opts.parsefnc = true;
      opts.text = '^ECI000026' + String.fromCharCode(...bytes).replace(/\^/g, '^^');
    }
  }
  try {
    return raw(opts)[0];
  } catch {
    throw new Error(
      digits ? 'チェック数字または番号が正しくありません。' : 'この値を指定の形式で表示できません。',
    );
  }
}

// グレースケールのPNGを端末上で作る。各行の先頭はフィルターなしを表す0。
function png(width, height, rows) {
  const compressed = zlibSync(rows, {level: 1});
  const bytes = new Uint8Array(57 + compressed.length);
  const view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let pos = 8;
  function chunk(name, data) {
    view.setUint32(pos, data.length);
    bytes.set(strToU8(name), pos + 4);
    bytes.set(data, pos + 8);
    view.setUint32(pos + 8 + data.length, crc32(bytes.subarray(pos + 4, pos + 8 + data.length)));
    pos += 12 + data.length;
  }
  const header = new Uint8Array(13);
  const size = new DataView(header.buffer);
  size.setUint32(0, width);
  size.setUint32(4, height);
  header[8] = 8;
  chunk('IHDR', header);
  chunk('IDAT', compressed);
  chunk('IEND', new Uint8Array());
  return {uri: 'data:image/png;base64,' + fromByteArray(bytes), width, height};
}

function barcodePng(card) {
  const {sbs, pixs, pixx, pixy} = encode(card);
  // 線形コードは左右12モジュール、二次元コードは四辺4モジュールの余白を保つ。
  const columns = sbs ? sbs.reduce((n, w) => n + w, 0) : pixx;
  const rows = sbs ? 1 : pixs.length / columns;
  const margin = sbs ? 12 : 4;
  const dx = Math.max(1, Math.min(24, Math.floor(960 / (columns + 2 * margin))));
  // PDF417では1行が複数モジュールの高さになる。
  const dy = sbs ? 280 : dx * (pixy / rows);
  const width = (columns + 2 * margin) * dx;
  const padding = sbs ? 20 : margin * dx;
  const height = rows * dy + 2 * padding;
  const stride = width + 1;
  const pixels = new Uint8Array(stride * height).fill(255);
  for (let y = 0; y < height; y++) pixels[y * stride] = 0;
  for (let y = 0; y < rows; y++) {
    const start = (padding + y * dy) * stride;
    let pos = start + 1 + margin * dx;
    for (let x = 0; x < (sbs ? sbs.length : columns); x++) {
      const next = pos + (sbs ? sbs[x] * dx : dx);
      if (sbs ? x % 2 === 0 : pixs[y * columns + x]) pixels.fill(0, pos, next);
      pos = next;
    }
    for (let line = 1; line < dy; line++) pixels.copyWithin(start + line * stride, start, start + stride);
  }
  return png(width, height, pixels);
}

exports.barcodePng = barcodePng;
