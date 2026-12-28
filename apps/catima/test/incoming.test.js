// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {setImmediate: tick} = require('node:timers/promises');
const {incoming, checkAndroidDocument} = require('../lib/incoming');
const {shareUrl} = require('../lib/transfer');
const {boot} = require('./harness');
const {expo} = require('../app.json');

const uri = 'content://media/external/file/45';
const file = mimeType => ({shareType: 'file', mimeType, value: uri});
const text = {shareType: 'url', value: shareUrl({store: '書店', cardid: '0001'})};

test('Androidで利用者が選択したファイルの種類と大きさをコピー前に確認する', () => {
  const uri = 'content://com.android.providers.downloads.documents/document/msf%3A123';
  for (const [kind, mb] of [
    ['image', 32],
    ['pdf', 32],
    ['import', 64],
  ]) {
    const size = mb * 1024 * 1024;
    checkAndroidDocument({uri}, kind);
    checkAndroidDocument({uri, size}, kind);
    assert.throws(() => checkAndroidDocument({uri, size: size + 1}, kind), new RegExp(mb + 'MB'));
    for (const invalid of ['file:///tmp/card', 'https://example.org/card', 'content:///card', undefined]) {
      assert.throws(() => checkAndroidDocument({uri: invalid}, kind), /端末/);
    }
  }
});

test('添付ファイルは1件だけ受け取り、本文のURLを参照しない', () => {
  assert.equal(incoming([]), undefined);
  assert.equal(incoming([text]).data.cards[0].cardid, '0001');
  const [, options] = expo.plugins.find(p => p[0] === 'expo-sharing');
  for (const type of options.android.singleShareMimeTypes) {
    if (type === 'text/plain') continue;
    const kind = type.startsWith('image/') ? 'image' : type === 'application/pdf' ? 'pdf' : 'import';
    assert.deepEqual(incoming([text, file(type)]), {type: 'File', kind, uri});
  }
  assert.equal(incoming([file('text/csv; charset=UTF-8')]).kind, 'import');
  assert.throws(() => incoming([file('image/png'), file('image/png')]), /1つずつ/);
  assert.throws(() => incoming([file('video/mp4')]), /形式/);
  for (const value of ['file:///tmp/a', 'https://example.org/demo.pdf', 'content:///bad']) {
    assert.throws(() => incoming([{...file('application/pdf'), value}]), /端末/);
  }
});

test('他のアプリからの画像は新規カードに反映し、編集中の下書きは変更しない', async () => {
  const db = {};
  const seen = [];
  const app = await boot(db, async (kind, state, read, value) => {
    seen.push([kind, value]);
    return {type: 'Scanned', value: '012345', format: 'CODE_128'};
  });
  app.offer(incoming([file('image/png')]));
  assert.ok(app.labels().includes('コードを読み取っています'));
  await tick();
  assert.equal(app.state().page, 'Editor');
  assert.equal(app.state().draft.cardid, '012345');
  assert.ok(!JSON.stringify(app.state()).includes(uri));
  app.type('店名またはカード名', '入力中');
  app.offer(incoming([file('application/pdf')]));
  await tick();
  assert.deepEqual(seen, [['image', uri]]);
  assert.match(app.errors.at(-1), /一覧/);
  assert.equal(app.state().draft.store, '入力中');
  assert.equal(db.value, undefined);
});

test('共有されたバックアップも取り込みを確定するまで保存しない', async () => {
  const db = {};
  const app = await boot(db, async () => incoming([text]));
  app.offer(incoming([file('application/zip')]));
  await tick();
  assert.equal(app.state().page, 'Preview');
  assert.equal(db.value, undefined);
  app.back();
  assert.equal(app.state().page, 'Home');
  app.offer(incoming([file('application/zip')]));
  await tick();
  app.tap('取り込む');
  assert.equal(JSON.parse(db.value).cards[0].cardid, '0001');
  assert.ok(!db.value.includes(uri));
});

test('取り込みと書き出し中は処理内容を表示し、二重保存や別の共有を受け付けない', async () => {
  const tasks = [];
  const db = {defer: fn => tasks.push(fn)};
  const app = await boot(db, async action => (action === 'import' ? incoming([text]) : {type: 'Cancel'}));
  app.offer(incoming([file('application/zip')]));
  assert.ok(app.labels().includes('ファイルを読み込んでいます'));
  await tick();
  app.tap('取り込む');
  assert.ok(app.labels().includes('カードを保存しています'));
  assert.ok(app.back());
  app.offer(incoming([text]));
  assert.equal(app.errors.length, 1);
  assert.equal(tasks.length, 1);
  assert.equal(db.value, undefined);
  tasks.shift()();
  assert.equal(JSON.parse(db.value).cards.length, 1);
  app.tap('メニュー');
  app.tap('ZIPを保存');
  assert.ok(app.labels().includes('バックアップを作成しています'));
  await tasks.shift()();
  assert.ok(app.labels().includes('ZIPを保存'));
  assert.equal(app.state().notice, '');
});
