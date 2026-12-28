'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {strFromU8, strToU8, unzipSync, zipSync} = require('fflate');
const {decodeBackup, encodeBackup, parseShareUrl, sharedCards, shareUrl} = require('../lib/transfer');
const {readBackup, importBackup} = require('../lib/backup');

test('バックアップを1MBずつ読み、サイズ違いや途中の失敗でもファイルを閉じる', async () => {
  const bytes = new Uint8Array(3 * 1024 * 1024 + 1);
  bytes.set([2, 5, 7], 1024 * 1024 - 1);
  let opens = 0;
  let closes = 0;
  function file(size, fail = false) {
    return {
      size,
      open(mode) {
        opens++;
        assert.equal(mode, 'r');
        let at = 0;
        return {
          async readBytes(n) {
            assert.ok(n <= 1024 * 1024);
            if (fail && at > 0) throw new Error('読み込み失敗');
            const chunk = bytes.subarray(at, at + Math.min(n, 320000));
            at += chunk.length;
            return chunk;
          },
          close() {
            closes++;
          },
        };
      },
    };
  }
  assert.deepEqual(await readBackup(file(bytes.length)), bytes);
  for (const size of [bytes.length - 1, bytes.length + 1, 0, 64 * 1024 * 1024 + 1]) {
    await assert.rejects(() => readBackup(file(size)));
  }
  await assert.rejects(() => readBackup(file(bytes.length, true)), /読み込み失敗/);
  assert.equal(opens, 4);
  assert.equal(closes, opens);
});

const card = {
  id: 42,
  store: '珈琲 "青" ☕',
  note: '回数券,残り3回\n\n特典の条件は A+B=100% & #1',
  cardid: '00001234',
  barcodeid: '会員+番号=001',
  barcodetype: 'QR_CODE',
  barcodeencoding: 'UTF-8',
  balance: '12345678901234567890.50',
  balancetype: 'JPY',
  validfrom: '2024-02-29',
  expiry: '2027-12-31',
  headercolor: -9977996,
  starstatus: true,
  archive: true,
  lastused: 1730493938,
  groups: ['フード,飲料', '旅行'],
};

test('FidMeでカード番号の先頭の0、セミコロン、備考を復元し、番号なしの件数を返す', async () => {
  const csv =
    'Retailer;Program;Added At;Reference;Firstname;Lastname\r\n' +
    '"Book; Shop";"A,B";2025;000001234567890123456;First;Last\r\n' +
    'Card;Expired;2023;;;\r\n';
  const archive = zipSync({'loyalty_programs.csv': strToU8(csv), 'user_profile.csv': strToU8('unrelated')});
  const {data, skipped} = await importBackup(archive);
  assert.equal(skipped, 1);
  assert.equal(data.cards.length, 1);
  const [book] = data.cards;
  assert.equal(book.store, 'Book; Shop');
  assert.equal(book.cardid, '000001234567890123456');
  assert.equal(book.note, 'A,B\n2025\nFirst Last');
  assert.equal(book.barcodetype, '');
  assert.deepEqual(decodeBackup(encodeBackup(data)), data);
  assert.throws(() =>
    decodeBackup(zipSync({'loyalty_programs.csv': strToU8(csv), 'catima.csv': strToU8(csv)})),
  );
});

test('Voucher Vaultの残高を千分の一単位まで保ち、旧形式の数値と期限も扱う', () => {
  const source = {
    description: '映画館',
    code: '001',
    codeType: 'QR',
    expires: '2030-01-02T00:00:00.000',
    color: 'BLUE',
  };
  const convert = vouchers => decodeBackup(strToU8(JSON.stringify(vouchers)));
  const data = convert([
    {...source, balanceMilliunits: 3500},
    {...source, balanceMilliunits: -1, codeType: 'TEXT'},
    {...source, balance: 13.57, codeType: 'CODE128', expires: null},
    {...source, balanceMilliunits: 9007199254740991},
  ]);
  assert.deepEqual(
    data.cards.map(c => c.balance),
    ['3.5', '-0.001', '13.57', '9007199254740.991'],
  );
  assert.equal(data.cards[0].balancetype, 'USD');
  assert.equal(data.cards[0].cardid, '001');
  assert.equal(data.cards[0].expiry, '2030-01-02');
  assert.equal(data.cards[0].headercolor, -16776961);
  assert.equal(data.cards[1].barcodetype, '');
  assert.equal(data.cards[2].expiry, '');
  assert.deepEqual(decodeBackup(encodeBackup(data)), data);
  for (const invalid of [{codeType: 'other'}, {color: 'other'}, {balanceMilliunits: 0.1}, {code: 123}]) {
    assert.throws(() => convert([source, {...source, ...invalid}]));
  }
});

test('ZIPはCatima v2の各表をCRLFで書き出し、複数行のメモとグループを復元する', () => {
  const wallet = {cards: [card], groups: [...card.groups, '未使用']};
  const bytes = encodeBackup(wallet);
  const csv = unzipSync(bytes)['catima.csv'];
  const text = strFromU8(csv);
  assert.ok(text.startsWith('2\r\n\r\n_id\r\n"フード,飲料"\r\n旅行\r\n未使用\r\n\r\n'));
  assert.ok(text.includes('42,"珈琲 ""青"" ☕",'));
  assert.ok(text.includes(',1709164800000,1830211200000,'));
  assert.ok(text.endsWith('cardId,groupId\r\n42,"フード,飲料"\r\n42,旅行\r\n'));
  assert.deepEqual(decodeBackup(csv), wallet);
  assert.deepEqual(decodeBackup(bytes), wallet);
  assert.deepEqual(decodeBackup(encodeBackup({cards: [], groups: []})), {cards: [], groups: []});
});

test('古いバックアップは列順が異なっても読み込み、未指定の文字コードを補う', () => {
  const csv =
    '\uFEFF2\n\n_id\n会員\n\ncardid,_id,store,note\n0001,9,書店,"書籍\n\n雑誌"\n\ncardId,groupId\n9,会員';
  const wallet = decodeBackup(
    zipSync({
      'catima.csv': strToU8(csv),
      'notes.txt': strToU8('カード以外の添付ファイル'),
    }),
  );
  assert.deepEqual(wallet.groups, ['会員']);
  assert.deepEqual(wallet.cards[0].groups, ['会員']);
  assert.equal(wallet.cards[0].note, '書籍\n\n雑誌');
  assert.equal(wallet.cards[0].cardid, '0001');
  assert.equal(wallet.cards[0].barcodeencoding, 'ISO-8859-1');
  const v1 = decodeBackup(strToU8('_id,store,note,cardid,barcodetype\n1,店,,A,CODE_128\n'));
  assert.equal(v1.cards[0].barcodetype, 'CODE_128');
  assert.equal(v1.cards[0].starstatus, false);
});

test('日付に時刻が含まれるときはCSVと共有リンクの両方で元のミリ秒を保つ', () => {
  const csv = '_id,store,cardid,validfrom,expiry\n1,Book,001,1601510400,1618053234\n';
  const wallet = decodeBackup(strToU8(csv));
  const written = strFromU8(unzipSync(encodeBackup(wallet))['catima.csv']);
  assert.match(written, /,1601510400,1618053234,/);
  const url = shareUrl(wallet.cards[0]);
  assert.match(decodeURIComponent(url), /validfrom=1601510400&expiry=1618053234/);
  assert.deepEqual(parseShareUrl(url), wallet.cards[0]);
  const changed = {...wallet.cards[0], validfrom: '', expiry: '2027-01-01'};
  assert.doesNotMatch(decodeURIComponent(shareUrl(changed)), /validfrom=|expiry=1618053234/);
});

test('共有項目の指定がなければメモ、残高、通貨をリンクに含めない', () => {
  for (const selection of [undefined, {}, {share_note: false}, {share_balance: false}]) {
    const link = shareUrl(card, selection);
    const value = parseShareUrl(link);
    assert.equal(value.note, '');
    assert.equal(value.balance, '0');
    assert.equal(value.balancetype, '');
    assert.doesNotMatch(link, /balance|JPY/);
  }
});

test('共有リンクはメモや特殊文字を復元し、端末内の分類や使用履歴を除外する', () => {
  const url = shareUrl(card, {share_note: true, share_balance: true});
  assert.ok(url.startsWith('https://catima.app/share#store%3D'));
  assert.doesNotMatch(url, /\?|_id|starstatus|archive|lastused|groups/);
  assert.deepEqual(parseShareUrl(url), {
    ...card,
    id: 1,
    starstatus: false,
    archive: false,
    lastused: 0,
    groups: [],
  });
});

test('共有文の複数のリンクから重複を除き、無関係なURLや過大な入力を拒否する', () => {
  const first = shareUrl(card);
  const second = shareUrl({...card, cardid: '0002'});
  const text = ['Catima', first, first, second].join('\n');
  const reply = sharedCards(text);
  assert.equal(reply.type, 'Incoming');
  assert.deepEqual(
    reply.data.cards.map(c => [c.id, c.cardid]),
    [
      [1, card.cardid],
      [2, '0002'],
    ],
  );
  assert.throws(() => sharedCards('カード名のみ'));
  assert.throws(() => sharedCards(first + '\nhttps://example.org/'));
  assert.throws(() => sharedCards(first + ' '.repeat(262144)));
});

test('旧共有URLと新形式を両方解釈し、併記された値はフラグメントを優先する', () => {
  const old = 'https://brarcher.github.io/loyalty-card-locker/share/?store=Tea%20Shop&note=&cardid=A%2BB';
  assert.equal(parseShareUrl(old).cardid, 'A+B');
  const current = parseShareUrl(
    'https://catima.app/share?cardid=old#store%3DGrocery%2BStore%26note%3D%26cardid%3Ddemo%26barcodetype%3DAZTEC%26starstatus%3D1',
  );
  assert.equal(current.store, 'Grocery Store');
  assert.equal(current.cardid, 'demo');
  assert.equal(current.barcodetype, 'AZTEC');
  assert.equal(current.starstatus, false);
  assert.throws(() => parseShareUrl('https://catima.app.invalid/share?store=x&note=&cardid=1'));
  assert.throws(() => parseShareUrl('https://catima.app/share#%ZZ'));
  assert.throws(() => parseShareUrl('https://catima.app/share?store=店&cardid=1'));
});

test('PKPassから表示番号とコードの内容を別々に取り込む', () => {
  const pass = {
    formatVersion: 1,
    organizationName: '運行会社',
    logoText: '夜行便',
    description: '乗車券',
    expirationDate: '2027-03-01T00:00:00+09:00',
    backgroundColor: 'rgb(10, 20, 30)',
    boardingPass: {primaryFields: [{label: '座席', value: '1A'}]},
    barcodes: [
      {format: 'PKBarcodeFormatPDF417', altText: '024', message: 'ABC024', messageEncoding: 'utf-8'},
    ],
  };
  const [ticket] = decodeBackup(zipSync({'pass.json': strToU8(JSON.stringify(pass))})).cards;
  assert.equal(ticket.store, '夜行便');
  assert.equal(ticket.note, '乗車券\n座席 1A');
  assert.equal(ticket.cardid, '024');
  assert.equal(ticket.barcodeid, 'ABC024');
  assert.equal(ticket.barcodetype, 'PDF_417');
  assert.equal(ticket.barcodeencoding, 'UTF-8');
  assert.equal(ticket.expiry, '2027-03-01');
  assert.equal(ticket.headercolor, 0xff0a141e | 0);
});

test('復元できないほど項目や画像が多いバックアップは作らない', () => {
  const groups = Array(125000).fill('A');
  assert.throws(() => encodeBackup({cards: [{...card, groups}], groups: ['A']}), /項目数/);
  const photos = {front: 'a', back: 'b', icon: 'c'};
  const cards = Array(3334).fill({...card, photos});
  assert.throws(() => encodeBackup({cards, groups: []}), /枚数/);
});

test('不完全なCSV、不正なID、破損したZIPを取り込まない', () => {
  for (const csv of [
    '2\n\n_id\n\n_id,store,cardid\n1,Book,01',
    '_id,store,cardid\n1,Book,01\n1,Food,02',
    '_id,store,cardid\n1,Book,"01',
    '_id,store,cardid\n1,Book,"01"extra',
    '_id,store,cardid\n-1,Book,01',
    '_id,store,cardid,headercolor\n1,Book,01,not a number',
    '_id,store,cardid\n1,Book',
    '_id,store,cardid\n1,,01',
  ])
    assert.throws(() => decodeBackup(strToU8(csv)));
  assert.throws(() => decodeBackup(new Uint8Array([0x50, 0x4b])));
  assert.throws(() => decodeBackup(zipSync({'other.csv': strToU8('x')})));
  assert.throws(() =>
    decodeBackup(
      zipSync({
        'pass.json': strToU8('{}'),
        'catima.csv': strToU8('_id,store,cardid\n1,Book,01'),
      }),
    ),
  );
  const zip = encodeBackup({cards: [card], groups: card.groups});
  assert.throws(() => decodeBackup(zip.subarray(0, zip.length - 10)));
  assert.throws(() => encodeBackup({cards: [{...card, expiry: '2023-02-29'}], groups: []}));
});
