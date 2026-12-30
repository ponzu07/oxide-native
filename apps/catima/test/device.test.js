// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const {test} = require('node:test');
const {setImmediate: tick} = require('node:timers/promises');
const {compileFunction} = require('node:vm');
const {boot} = require('./harness');
const {photoSamples} = require('./photo-samples');

const path = require.resolve('../lib/device');
const load = compileFunction(readFileSync(path, 'utf8'), ['exports', 'require'], {filename: path});
const cache = 'file:///cache';
const copy = cache + '/DocumentPicker/card';
const content = 'content://picker/card';

function device(os, scanner, codes = [], backup) {
  const removed = [];
  const picks = [];
  class File {
    constructor(uri) {
      this.uri = uri;
      this.exists = true;
      this.size = backup?.length;
    }
    open(mode) {
      assert.equal(mode, 'r');
      let offset = 0;
      return {
        readBytes(length) {
          const chunk = backup.subarray(offset, offset + length);
          offset += chunk.length;
          return chunk;
        },
        close() {},
      };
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

test('iOSで写真を再圧縮した会員証を取り込んでも増えず、1画素が違う場合は両方残す', async () => {
  const {zipSync, strToU8} = require('fflate');
  const {PNG} = require('pngjs');
  const {original, compressed, changed} = photoSamples();
  assert.notDeepEqual(original, compressed);
  const pixels = bytes => PNG.sync.read(Buffer.from(bytes)).data;
  const scanner = {
    samePhotoAsync: async (left, right) => pixels(left).equals(pixels(right)),
  };
  const db = {};
  for (const [photo, count] of [[original, 1], [compressed, 1], [changed, 2]]) {
    const zip = zipSync({
      'catima.csv': strToU8('_id,store,cardid\n1,Book,000314159\n'),
      'card_1_front.png': photo,
    });
    const {app} = device('ios', scanner, [], zip);
    const wallet = await boot(db, app.perform, app.capabilities, 'ios');
    await wallet.offer({type: 'File', kind: 'import', uri: copy});
    assert.equal(wallet.state().page, 'Preview');
    wallet.tap('取り込む');
    const cards = JSON.parse(db.value).cards;
    assert.equal(cards.length, count);
    assert.deepEqual(Buffer.from(db.images.get(cards[0].photos.front)), original);
    if (count === 2) assert.deepEqual(Buffer.from(db.images.get(cards[1].photos.front)), changed);
    wallet.close();
  }
});

test('写真を照合できるiOS版でもパスワード付きZIPにはAndroid版を案内する', async () => {
  const zip = readFileSync(__dirname + '/demo-protected.zip');
  const {app, removed} = device('ios', {samePhotoAsync: assert.fail}, [], zip);
  assert.equal(app.capabilities.zip_password, false);
  await assert.rejects(app.perform('import', {wallet: {cards: []}}), /AndroidのAPK/);
  assert.deepEqual(removed, [copy]);
});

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

function links(initial) {
  let onURL;
  return {
    getInitialURL: async () => initial,
    addEventListener(event, handle) {
      assert.equal(event, 'url');
      onURL = handle;
      return {remove() { onURL = undefined; }};
    },
    open: url => onURL?.({url}),
  };
}

test('iOSでCSVの重複通知を1回だけ扱い、キャンセル後に開き直して保存できる', async () => {
  const url = 'file:///Documents/Inbox/demo.csv';
  const events = links(url);
  const seen = [];
  const {app, removed, picks} = device('ios', {
    async takeDocumentAsync(uri) {
      seen.push(uri);
      await tick();
      return {kind: 'import', uri: copy};
    },
  }, [], readFileSync(__dirname + '/demo.csv'));
  const db = {};
  const wallet = await boot(db, app.perform);
  const subscription = app.listenForDocuments(events, wallet.offer);
  await events.open(url);
  await tick();
  assert.deepEqual(seen, [url]);
  assert.equal(wallet.state().page, 'Preview');
  assert.equal(wallet.state().incoming.cards.length, 8);
  assert.deepEqual(removed, [copy]);
  assert.deepEqual(picks, []);
  assert.equal(db.value, undefined);
  wallet.tap('戻る');
  assert.equal(wallet.state().page, 'Home');
  assert.equal(wallet.state().incoming, null);
  assert.equal(db.value, undefined);
  await events.open(url);
  await tick();
  assert.equal(wallet.state().incoming.cards.length, 8);
  assert.deepEqual(removed, [copy, copy]);
  wallet.tap('取り込む');
  assert.equal(JSON.parse(db.value).cards.length, 8);
  assert.ok(!db.value.includes('file:///'));
  subscription.remove();
  await events.open(url);
  assert.deepEqual(seen, [url, url]);
});

test('iOSで受け取った写真を読み取り、編集中に別の書類が届いたらコピーだけを片付ける', async () => {
  const events = links(null);
  const seen = [];
  const {app, removed} = device('ios', {
    async takeDocumentAsync(url) {
      seen.push(url);
      return {kind: 'image', uri: copy};
    },
    async scanImageAsync(uri) {
      assert.equal(uri, copy);
      return [{type: 'CODE_128', data: '000314159'}];
    },
  });
  const wallet = await boot({}, app.perform);
  const subscription = app.listenForDocuments(events, wallet.offer);
  await events.open('https://example.invalid/card.png');
  assert.deepEqual(seen, []);
  await events.open('file:///Documents/Inbox/a.png');
  await tick();
  assert.equal(wallet.state().draft.cardid, '000314159');
  await events.open('file:///Documents/Inbox/b.png');
  assert.match(wallet.errors.at(-1), /一覧/);
  assert.equal(wallet.state().draft.cardid, '000314159');
  assert.deepEqual(removed, [copy, copy]);
  subscription.remove();
});

test('iOSで開けなかった書類の名前を表示せず、画面を閉じた後に届いたコピーを残さない', async () => {
  const events = links('file:///Documents/Inbox/secret.zip');
  const {app, removed} = device('ios', {
    async takeDocumentAsync(url) {
      if (url.endsWith('.zip')) throw new Error(url);
      await tick();
      return {kind: 'pdf', uri: copy};
    },
  });
  const notices = [];
  const subscription = app.listenForDocuments(events, value => notices.push(value));
  await tick();
  assert.equal(notices[0].type, 'Notice');
  assert.ok(!notices[0].text.includes('secret'));
  const late = events.open('file:///Documents/Inbox/example.pdf');
  subscription.remove();
  await late;
  assert.deepEqual(removed, [copy]);
  assert.equal(notices.length, 1);
  assert.equal(device('ios', null).app.listenForDocuments(events, assert.fail), undefined);
});

test('iOSで読み込み直前に画面を閉じたときや受付に失敗したときもコピーを削除する', async () => {
  const events = links(null);
  const {app, removed} = device('ios', {
    async takeDocumentAsync() { return {kind: 'import', uri: copy}; },
  });
  const wallet = await boot({}, assert.fail);
  const subscription = app.listenForDocuments(events, file => {
    const result = wallet.offer(file);
    wallet.close();
    return result;
  });
  await events.open('file:///Documents/Inbox/backup.csv');
  await tick();
  assert.deepEqual(removed, [copy]);
  subscription.remove();

  const notices = [];
  const again = app.listenForDocuments(events, file => {
    if (file.type === 'File') throw new Error('backup.csv');
    notices.push(file.text);
  });
  await events.open('file:///Documents/Inbox/backup.csv');
  assert.deepEqual(removed, [copy, copy]);
  assert.match(notices[0], /書類を開けません/);
  assert.ok(!notices[0].includes('backup.csv'));
  again.remove();
});
