'use strict';

const {readFileSync} = require('node:fs');
const {prepareZXingModule, readBarcodes} = require('zxing-wasm/reader');

// 実際の画面も同じ条件で読み取る。WASMは外部サーバーから取得しない。
prepareZXingModule({
  overrides: {wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm'))},
});
exports.decode = png => readBarcodes(png, {textMode: 'Plain', tryHarder: true});

// 最初の2列はCatimaの形式名と保存値。ZXingはUPCを13桁に展開する。
exports.examples = [
  ['AZTEC', 'AZ-1245789'],
  ['CODABAR', 'A123456A'],
  ['CODE_39', 'AB-1234'],
  ['CODE_93', 'Oxide91'],
  ['CODE_128', 'A001289'],
  ['DATA_MATRIX', 'DM-000017'],
  ['EAN_8', '96385074'],
  ['EAN_13', '4006381333931'],
  ['ITF', '00123456'],
  ['PDF_417', 'TICKET-03486'],
  ['QR_CODE', 'https://example.org/t/Shop-331'],
  ['UPC_A', '036000291452', '0036000291452', 'EAN13'],
  ['UPC_E', '04252614', '0042100005264'],
].map(([type, value, text = value, format = type.replace('_', '')]) => ({type, value, text, format}));
