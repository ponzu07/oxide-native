// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createHash} = require('node:crypto');
const {crc32} = require('node:zlib');
const {strToU8, unzipSync, zipSync} = require('fflate');
const {setNativeChecks} = require('../lib/binary');
const {barcodePng} = require('../lib/barcode');
const {importBackup, saveBackups} = require('../lib/backup');
const {decodeBackup, encodeBackup, shareUrl} = require('../lib/transfer');

function picture(id) {
  const {uri} = barcodePng({barcodetype: 'QR_CODE', cardid: id});
  return Uint8Array.from(Buffer.from(uri.split(',')[1], 'base64'));
}
const csv = strToU8('_id,store,cardid\n42,Book,000001\n79,Cafe,000002\n');
const input = {
  'catima.csv': csv,
  'card_42_front.png': picture('FRONT'),
  'card_42_back.png': picture('BACK'),
  'card_42_icon.png': picture('ICON'),
  'card_79_front.png': picture('FRONT'),
};

function folders() {
  const images = new Map();
  const wallet = decodeBackup(zipSync(input), images);
  wallet.groups = ['書店', '未分類'];
  wallet.cards[0].groups = ['書店'];
  wallet.cards[0].photos = {front: wallet.cards[0].photos.front};
  // 同じ写真を使うカードでもZIPにはそれぞれのファイルが必要。
  const [first, next] = wallet.cards;
  wallet.cards.push({...next, id: 80}, {...next, id: 81}, {...first, id: 82});
  const files = new Map();
  const steps = [];
  const options = {
    imageSizes: () => new Map([...images].map(([key]) => [key, 12 * 1024 * 1024])),
    confirm: async (total, encrypted) => {
      steps.push(['confirm', total, encrypted]);
      return true;
    },
    directory: async () => {
      steps.push(['open']);
      return {
        createFile(name, type) {
          assert.equal(type, 'application/zip');
          return {
            write(data) {
              files.set(name, data);
            },
            digest(algorithm) {
              assert.equal(algorithm, 'SHA-256');
              return createHash('sha256').update(files.get(name)).digest('hex');
            },
          };
        },
      };
    },
  };
  const save = protection =>
    saveBackups({wallet, protected_zip: !!protection}, key => images.get(key), protection, options);
  return {options, files, steps, wallet, images, save};
}

test('大きな写真は単独で復元できるZIPに分け、同じ会員証の別IDを同じZIPにまとめる', async () => {
  const {files, save, steps, wallet} = folders();
  assert.match((await save()).text, /ZIP2個を保存/);
  assert.deepEqual(steps, [['confirm', 2, false], ['open']]);
  const [first, second] = files.keys();
  assert.match(first, /^catima-\d+-1-of-2\.zip$/);
  assert.equal(second, first.replace('-1-of-', '-2-of-'));
  const recovered = [...files.values()].map(data => decodeBackup(data));
  assert.deepEqual(
    recovered.map(part => part.cards.map(c => c.id)),
    [
      [42, 82],
      [79, 80, 81],
    ],
  );
  for (const part of recovered) assert.deepEqual(part.groups, wallet.groups);
  assert.deepEqual(
    recovered.flatMap(part => part.cards).sort((a, b) => a.id - b.id),
    wallet.cards,
  );
});

test('分割を断れば保存先も開かず、通常サイズは確認なしで元の順のまま保存する', async () => {
  const {files, steps, wallet, images, options, save} = folders();
  options.confirm = async () => false;
  assert.equal((await save()).type, 'Cancel');
  assert.equal(steps.length, 0);
  options.imageSizes = () => new Map([...images].map(([key, bytes]) => [key, bytes.length]));
  assert.match((await save()).text, /^catima-\d+\.zipを保存しました。$/);
  assert.deepEqual(steps, [['open']]);
  assert.deepEqual(decodeBackup([...files.values()][0]), wallet);
});

test('写真なしでもCSVのバイト数で分け、引用符・改行・日本語・グループを復元できる', async () => {
  const {files, steps, wallet, options, save} = folders();
  options.imageSizes = () => assert.fail('写真なし');
  const group = '会員,"特典"';
  wallet.groups = [group, '未分類'];
  wallet.cards = wallet.cards.slice(0, 2).map(({photos, ...card}) => ({
    ...card,
    store: '書店',
    cardid: '00001',
    note: 'あ'.repeat(699000) + '"'.repeat(1600) + '\n終' + card.id,
    groups: [group],
  }));
  assert.throws(() => encodeBackup(wallet), /大きすぎ/);
  assert.match((await save()).text, /ZIP2個を保存/);
  assert.deepEqual(steps, [['confirm', 2, false], ['open']]);
  const cards = [];
  for (const bytes of files.values()) {
    const part = decodeBackup(bytes);
    assert.deepEqual(part.groups, wallet.groups);
    cards.push(...part.cards);
  }
  assert.deepEqual(cards, wallet.cards);
});

test('CSVの項目数が上限を超えても会員証を欠落させず、1枚で超えるときは保存前に止める', async () => {
  const {files, wallet, steps, save} = folders();
  const {photos, ...card} = wallet.cards[0];
  wallet.groups = Array.from({length: 1000}, (_, i) => 'g' + i);
  wallet.cards = Array.from({length: 125}, (_, i) => ({
    ...card,
    id: i + 1,
    cardid: '0' + i,
    groups: wallet.groups,
  }));
  assert.throws(() => encodeBackup(wallet), /項目数/);
  assert.match((await save()).text, /ZIP2個を保存/);
  const restored = [...files.values()].flatMap(data => decodeBackup(data).cards);
  assert.deepEqual(
    restored.map(card => [card.id, card.groups.length]),
    wallet.cards.map(card => [card.id, 1000]),
  );
  wallet.cards = [{...card, note: 'A'.repeat(4 * 1024 * 1024)}];
  files.clear();
  steps.length = 0;
  await assert.rejects(save(), /大きすぎ/);
  assert.deepEqual(steps, []);
  assert.equal(files.size, 0);
});

test('2個目の暗号化をキャンセルしたとき、平文に戻さず保存できた件数を通知する', async () => {
  const {save, steps, files} = folders();
  const protectedBytes = Uint8Array.of(1, 2, 3);
  let count = 0;
  await assert.rejects(
    save({protectAsync: async () => (++count === 1 ? protectedBytes : null)}),
    /2個のうち1個のみ/,
  );
  assert.deepEqual(steps, [['confirm', 2, true], ['open']]);
  assert.deepEqual([...files.values()], [protectedBytes]);
});

test('分割保存の途中で容量不足になった場合とファイルの照合失敗を区別する', async () => {
  const {options, save} = folders();
  const folder = await options.directory();
  const create = folder.createFile;
  let count = 0;
  folder.createFile = (...args) => {
    if (count++) throw new Error('full');
    return create(...args);
  };
  options.directory = async () => folder;
  await assert.rejects(save(), /2個のうち1個のみ/);
  folder.createFile = () => ({
    write() {},
    digest() {
      return 'mismatch';
    },
  });
  await assert.rejects(save(), /保存を確認できませんでした/);
  options.imageSizes = () => new Map();
  await assert.rejects(save(), /画像を確認できない/);
});

test('端末での照合に切り替えても同じ画像を参照し、ZIPとPNGの範囲を取り違えない', t => {
  const backup = zipSync(input, {level: 0});
  const images = new Map();
  const wallet = decodeBackup(backup, images);
  const checks = [];
  setNativeChecks({
    photoDigest: data => createHash('sha256').update(data).digest(),
    crc32(data) {
      checks.push([data.byteOffset, data.byteLength]);
      return crc32(data);
    },
  });
  t.after(() => setNativeChecks(null));
  const restored = new Map();
  assert.deepEqual(decodeBackup(backup, restored), wallet);
  assert.deepEqual(restored, images);
  assert.ok(checks.some(([offset]) => offset === 0));
  assert.ok(checks.some(([offset]) => offset > 0));
  const changed = Buffer.from(backup);
  changed[changed.indexOf(Buffer.from(input['card_42_front.png'])) + 100] ^= 1;
  assert.throws(() => decodeBackup(changed));
});

test('PKPassのロゴは高解像度を優先し、翻訳した表示名とともに保存する', () => {
  const images = new Map();
  const data = decodeBackup(
    zipSync({
      'pass.json': strToU8(
        JSON.stringify({
          formatVersion: 1,
          logoText: 'SHOP',
          description: 'NOTE',
          serialNumber: '003',
          storeCard: {primaryFields: [{label: 'SEAT', value: '12A'}]},
        }),
      ),
      'en.lproj/pass.strings': strToU8('"SHOP" = "Store";'),
      'ja.lproj/pass.strings': strToU8('"SHOP" = "書店";\n"NOTE" = "会員証";\n"SEAT" = "座席";'),
      'logo@3x.png': input['card_42_icon.png'],
      'logo.png': input['card_42_back.png'],
    }),
    images,
    {},
    'ja-JP',
  );
  const [card] = data.cards;
  assert.equal(card.store, '書店');
  assert.equal(card.cardid, '003');
  assert.equal(card.note, '会員証\n座席 12A');
  assert.deepEqual(images.get(card.photos.icon), input['card_42_icon.png']);
  assert.equal(images.size, 1);
  const again = encodeBackup(data, key => images.get(key));
  assert.deepEqual(decodeBackup(again), data);
});

test('表・裏・アイコンを保持し、ID変更後も同じ画像を別のカードと取り違えない', () => {
  const images = new Map();
  const wallet = decodeBackup(zipSync(input), images);
  const [book, cafe] = wallet.cards;
  assert.equal(images.size, 3);
  assert.equal(book.photos.front, cafe.photos.front);
  assert.deepEqual(images.get(book.photos.back), input['card_42_back.png']);
  assert.ok(!shareUrl(book).includes(book.photos.front));
  book.id = 5;
  const reads = [];
  const again = encodeBackup(wallet, key => {
    reads.push(key);
    return images.get(key);
  });
  assert.equal(reads.length, images.size);
  const files = unzipSync(again);
  const restored = new Map();
  decodeBackup(Buffer.from(again), restored);
  for (const bytes of restored.values()) {
    assert.equal(bytes.constructor, Uint8Array);
    assert.equal(bytes.buffer.byteLength, bytes.byteLength);
  }
  for (const side of ['front', 'back', 'icon']) {
    assert.deepEqual(files['card_5_' + side + '.png'], input['card_42_' + side + '.png']);
  }
  assert.ok(!files['card_42_icon.png']);
  const reopened = new Map();
  assert.deepEqual(decodeBackup(again, reopened), wallet);
  assert.deepEqual(reopened, images);
  assert.throws(() => encodeBackup(wallet, () => undefined));
  assert.throws(() => encodeBackup(wallet, () => input['card_42_back.png']));
});

test('壊れた画像や紐付かない画像は取り込み途中で失わない', () => {
  for (const extra of [
    {'card_79_back.png': new Uint8Array([1, 2])},
    {'card_90_back.png': picture('UNKNOWN')},
    {'card_79_back.png': picture('A').slice(0, -1)},
  ]) {
    const images = new Map();
    assert.throws(() => decodeBackup(zipSync({...input, ...extra}), images));
    assert.equal(images.size, 0);
  }
});

test('ZIP内の会員番号が1桁壊れても取り込みを拒否する', () => {
  const bytes = zipSync({'catima.csv': csv}, {level: 0});
  const changed = Buffer.from(bytes);
  const index = changed.indexOf('000001');
  assert.ok(index > 0);
  changed[index] = 57;
  assert.throws(() => decodeBackup(new Uint8Array(changed)));
});

test('本家で再保存された写真は店名・番号・面と画素が一致したときだけ元の画像を使う', async () => {
  const images = new Map();
  const wallet = decodeBackup(zipSync(input), images);
  const [book, cafe] = wallet.cards;
  const front = picture('REENCODED');
  const other = picture('CHANGED');
  const zip = zipSync({
    'catima.csv': strToU8('_id,store,cardid\n1,Book,000001\n79,Cafe,000099\n'),
    'card_1_front.png': front,
    'card_1_back.png': other,
    'card_1_icon.png': input['card_42_icon.png'],
    'card_79_front.png': front,
  });
  const calls = [];
  const compare = {
    async samePhotoAsync(left, right) {
      calls.push([left, right]);
      return left === images.get(book.photos.front);
    },
  };
  const imported = await importBackup(zip, compare, wallet, key => images.get(key));
  const [returned, otherNumber] = imported.data.cards;
  assert.deepEqual(calls, [
    [images.get(book.photos.front), front],
    [images.get(book.photos.back), other],
  ]);
  assert.equal(returned.photos.front, book.photos.front);
  assert.equal(returned.photos.icon, book.photos.icon);
  assert.deepEqual(imported.images.get(returned.photos.back), other);
  assert.notEqual(otherNumber.photos.front, cafe.photos.front);
  assert.deepEqual(images.get(book.photos.front), input['card_42_front.png']);
  for (const module of [
    null,
    {
      samePhotoAsync: async () => {
        throw new Error();
      },
    },
  ]) {
    const safe = await importBackup(zip, module, wallet, key => images.get(key));
    assert.deepEqual(safe.images.get(safe.data.cards[0].photos.front), front);
  }
});
