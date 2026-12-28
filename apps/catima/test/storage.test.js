// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {DatabaseSync} = require('node:sqlite');
const test = require('node:test');
const assert = require('node:assert/strict');
const {createStorage} = require('../lib/storage');
const {photoKey} = require('../lib/photos');
const {barcodePng} = require('../lib/barcode');

function sqlite() {
  const raw = new DatabaseSync(':memory:');
  return {
    execSync: sql => raw.exec(sql),
    runSync: (sql, ...args) => raw.prepare(sql).run(...args),
    getFirstSync: (sql, ...args) => raw.prepare(sql).get(...args),
    getAllSync: (sql, ...args) => raw.prepare(sql).all(...args),
    withTransactionSync(fn) {
      raw.exec('BEGIN');
      try {
        fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

function setup(value) {
  const db = sqlite();
  const legacy = {
    value,
    getItemSync: () => legacy.value,
    removeItemSync() {
      legacy.value = undefined;
    },
  };
  return {db, legacy, start: () => createStorage(() => db, legacy)};
}

const old = JSON.stringify({cards: [{id: 1}], groups: []});
const png = Uint8Array.from(
  Buffer.from(barcodePng({barcodetype: 'QR_CODE', cardid: 'photo'}).uri.split(',')[1], 'base64'),
);
const key = photoKey(png);
const images = new Map([[key, png]]);
const together = {
  cards: [
    {id: 1, photos: {front: key}},
    {id: 2, photos: {icon: key}},
  ],
  groups: [],
};

function write(storage, wallet, pending = new Map()) {
  storage.write(JSON.stringify(wallet), wallet, pending);
}

test('旧版のデータは画像とカードを同時に保存できた後で移行する', () => {
  const {db, legacy, start} = setup(old);
  const storage = start();
  assert.equal(storage.read(), old);
  db.execSync("CREATE TRIGGER no_space BEFORE INSERT ON photos BEGIN SELECT RAISE(ABORT,'full'); END");
  assert.throws(() => write(storage, together, images), /full/);
  assert.equal(legacy.value, old);
  assert.equal(start().read(), old);
  db.execSync('DROP TRIGGER no_space');
  write(storage, together, images);
  assert.equal(legacy.value, undefined);
  const next = start();
  assert.deepEqual(JSON.parse(next.read()), together);
  assert.deepEqual(next.readImage(key), png);
});

test('共有画像は最後の参照を消したときだけ削除する', () => {
  const storage = setup().start();
  assert.equal(storage.read(), null);
  write(storage, together, images);
  assert.deepEqual(storage.imageSizes(), new Map([[key, png.length]]));
  write(storage, {...together, cards: together.cards.slice(1)});
  assert.deepEqual(storage.readImage(key), png);
  write(storage, {cards: [], groups: []});
  assert.equal(storage.imageSizes().size, 0);
  assert.throws(() => storage.readImage(key));
});

test('並べ替えを保存してもカードの移行や更新を行わない', () => {
  const {start, legacy} = setup(old);
  const first = start();
  first.read();
  first.writeOrder(3);
  const second = start();
  assert.equal(second.read(), old);
  assert.equal(second.readOrder(), 3);
  assert.equal(legacy.value, old);
  write(first, together, images);
  assert.equal(first.readOrder(), 3);
});

test('未取得の画像や別の画像を登録せず古い画面からの上書きも拒否する', () => {
  const {start} = setup(old);
  const first = start();
  const second = start();
  first.read();
  second.read();
  assert.throws(() => write(first, together));
  assert.throws(() => write(first, together, new Map([[key, png.slice(0, 10)]])));
  assert.equal(start().read(), old);
  write(first, together, images);
  assert.throws(() => write(second, {cards: [], groups: []}));
  assert.deepEqual(JSON.parse(start().read()), together);
  assert.deepEqual(first.readImage(key), png);
});

test('壊れた画像を別の写真として表示しない', () => {
  const {db, start} = setup();
  const storage = start();
  storage.read();
  write(storage, together, images);
  db.runSync('UPDATE photos SET bytes = ?', Uint8Array.from([0, 1, 2]));
  assert.throws(() => storage.readImage(key));
  assert.deepEqual(JSON.parse(start().read()), together);
  write(storage, together, images);
  assert.deepEqual(storage.readImage(key), png);
  db.runSync('DELETE FROM photos WHERE digest = ?', key);
  assert.throws(() => storage.readImage(key));
  write(storage, together, images);
  assert.deepEqual(storage.readImage(key), png);
});
