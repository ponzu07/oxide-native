// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const {test} = require('node:test');
const {compileFunction} = require('node:vm');

const path = require.resolve('../lib/device');
const load = compileFunction(readFileSync(path, 'utf8'), ['exports', 'require'], {filename: path});
const cache = 'file:///cache';
const copy = cache + '/DocumentPicker/card';
const content = 'content://picker/card';

function device(os, scanner, codes = []) {
  const removed = [];
  const picks = [];
  class File {
    constructor(uri) {
      this.uri = uri;
      this.exists = true;
    }
    delete() {
      removed.push(this.uri);
    }
  }
  const modules = {
    'react-native': {Platform: {OS: os}},
    expo: {requireOptionalNativeModule: name => (name === 'CatimaScanner' ? scanner : null)},
    'expo-clipboard': {},
    'expo-sharing': {},
    'expo-file-system': {File, Paths: {cache, join: (...parts) => parts.join('/')}},
    'expo-document-picker': {
      async getDocumentAsync(options) {
        picks.push(options);
        return {assets: [{uri: os === 'ios' ? copy : content}]};
      },
    },
    'expo-camera': {Camera: {scanFromURLAsync: async () => codes}},
  };
  const app = {};
  const local = createRequire(path);
  load(app, name => modules[name] ?? local(name));
  return {app, removed, picks};
}

test('iOSのアプリでは画像とPDFを端末で読み取り、選択時のコピーを削除する', async () => {
  const {app, removed, picks} = device('ios', {
    scanImageAsync: uri => (uri === copy ? [{type: 'CODE_128', data: '000314159'}] : []),
    scanPdfAsync: () => [
      {type: 'QR_CODE', data: '001', page: '1'},
      {type: 'QR_CODE', data: '002', page: '2'},
    ],
  });
  assert.deepEqual(app.capabilities, {pdf: true, zip_password: false});
  assert.equal(app.takeShare(), undefined);
  assert.deepEqual(await app.perform('image'), {type: 'Scanned', format: 'CODE_128', value: '000314159'});
  assert.deepEqual(await app.perform('pdf'), {
    type: 'Candidates',
    entries: [
      {format: 'QR_CODE', value: '001', page: 1},
      {format: 'QR_CODE', value: '002', page: 2},
    ],
  });
  assert.deepEqual(removed, [copy, copy]);
  assert.deepEqual(picks.map(p => [p.type, p.copyToCacheDirectory]), [
    ['image/*', true],
    ['application/pdf', true],
  ]);
});

test('読めない画像やPDFでも一時ファイルを削除し、元のファイル名を表示しない', async () => {
  const {app, removed} = device('ios', {
    scanImageAsync: () => [],
    scanPdfAsync: async () => { throw new Error('invalid card-123.pdf'); },
  });
  await assert.rejects(app.perform('image'), /^Error: バーコードが見つかりません/);
  await assert.rejects(app.perform('pdf'), error =>
    error.message.includes('20ページ') && !error.message.includes('card-123'));
  assert.deepEqual(removed, [copy, copy]);
});

test('iOSのExpo GoではPDFを隠し、画像はQRコードに限定する', async () => {
  const {app, removed} = device('ios', null);
  assert.equal(app.capabilities.pdf, false);
  await assert.rejects(app.perform('image'), /iOSのExpo Go/);
  assert.deepEqual(removed, [copy]);
  const qr = device('ios', null, [{type: 'qr', data: '0007'}]);
  assert.equal((await qr.app.perform('image')).value, '0007');
});

test('AndroidのAPKでは共有されたファイルをコピーしてから読み取る', async () => {
  const {app, removed, picks} = device('android', {
    copySharedAsync: uri => (uri === content ? copy : null),
    scanPdfAsync: uri => (uri === copy ? [{type: 'QR_CODE', data: '002'}] : []),
  });
  assert.equal((await app.perform('pdf', {}, null, content)).value, '002');
  assert.deepEqual(picks, []);
  assert.deepEqual(removed, [copy]);
});
