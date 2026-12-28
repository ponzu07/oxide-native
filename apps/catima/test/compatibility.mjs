// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setImmediate} from 'node:timers/promises';
import {strFromU8, unzipSync} from 'fflate';
import {importBackup} from '../lib/backup.js';
import {decodeBackup, encodeBackup} from '../lib/transfer.js';
import {boot} from './harness.js';

const root = process.argv[2];
assert.ok(root, '引数にCatimaのソースディレクトリを指定してください。');
const fixtures = join(root, 'app/src/test/res/protect/card_locker');
const names = readdirSync(fixtures, {recursive: true})
  .filter(name => /^catima_v[12].*\.csv$|^fidme\.zip$|^vouchervault\.json$|\.pkpass$/.test(name))
  .sort();
assert.ok(names.length >= 15, 'Catimaの参照版の見本が見つかりません。');

for (const name of names) {
  const bytes = readFileSync(join(fixtures, name));
  if (name === 'catima_v1_invalid_colors.csv') {
    assert.throws(() => decodeBackup(bytes));
    console.log(name, '不正な色を検出');
    continue;
  }
  const db = {};
  const app = await boot(db, () => importBackup(bytes));
  app.tap('バックアップから取り込む');
  await setImmediate();
  assert.equal(app.state().page, 'Preview', name);
  assert.equal(db.value, undefined);
  const {cards, groups} = app.state().incoming;
  assert.ok(cards.length > 0);
  app.tap('取り込む');
  assert.equal(app.state().page, 'Home', name + ' ' + app.state().notice);
  const wallet = JSON.parse(db.value);
  assert.equal(wallet.cards.length, cards.length);
  assert.equal(wallet.groups.length, groups.length);
  const images = db.images ?? new Map();
  const backup = encodeBackup(wallet, key => images.get(key));
  if (name === 'catima_v2.csv') {
    const csv = strFromU8(unzipSync(backup)['catima.csv']);
    assert.match(csv, /,1601510400,1618053234,/);
    assert.match(csv, /,,1618041729,/);
  }
  app.close();
  const restored = new Map();
  assert.deepEqual(decodeBackup(backup, restored), wallet);
  assert.deepEqual(restored, images);
  const again = await boot(db, () => importBackup(backup));
  again.tap('メニュー');
  again.tap('ファイルから取り込む');
  await setImmediate();
  again.tap('取り込む');
  assert.equal(again.state().page, 'Home');
  assert.deepEqual(again.state().wallet, wallet);
  assert.deepEqual(JSON.parse(db.value), wallet);
  again.close();
  console.log(name, `カード${cards.length}件、グループ${groups.length}件、画像${images.size}枚`);
}
console.log(`${names.length}件を確認しました。`);
