// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {strFromU8, strToU8, zipSync} = require('fflate');
const {MAX_FILE, MAX_ENTRIES, check, readZip} = require('./archive');
const {MAX_PHOTO, SIDES, photoKey} = require('./photos');

const MAX_TEXT = 4 * 1024 * 1024;
const MAX_FIELDS = 250000;
const passLogos = ['logo@3x.png', 'logo@2x.png', 'logo.png', 'icon@3x.png', 'icon@2x.png', 'icon.png'];
const photoName = /^card_([1-9]\d*)_(front|back|icon)\.png$/;
const DEFAULT_COLOR = 0xff006a66 | 0;
const fields = [
  '_id',
  'store',
  'note',
  'validfrom',
  'expiry',
  'balance',
  'balancetype',
  'cardid',
  'barcodeid',
  'barcodetype',
  'barcodeencoding',
  'headercolor',
  'starstatus',
  'lastused',
  'archive',
];
const contentFields = fields.slice(1, fields.indexOf('starstatus'));

function integer(value, min, max) {
  const n = Number(value);
  check(/^-?\d+$/.test(value) && Number.isSafeInteger(n) && n >= min && n <= max);
  return n;
}

// Catimaの有効日と期限はミリ秒、最終使用日時は秒で保存される。
function date(value) {
  if (!value) return '';
  const d = new Date(integer(value, -62135596800000, 253402300799999));
  return d.toISOString().slice(0, 10);
}

function timestamp(iso, original) {
  if (!iso) return '';
  if (original != null && date(String(original)) === iso) return String(original);
  const ms = Date.parse(iso + 'T00:00:00Z');
  check(Number.isFinite(ms) && date(String(ms)) === iso, '日付を確認してください。');
  return String(ms);
}

function cardFrom(row) {
  check(row.store?.trim() && row.cardid, 'カード名か会員番号がありません。');
  const encoding = (row.barcodeencoding || 'ISO-8859-1').toUpperCase();
  return {
    id: integer(row._id, 1, 2147483647),
    store: row.store,
    note: row.note || '',
    validfrom: date(row.validfrom),
    expiry: date(row.expiry),
    // 本家の旧版や外部データでは午前0時以外の時刻も保存されている。
    ...(Number(row.validfrom) % 86400000 && {validfrom_ms: Number(row.validfrom)}),
    ...(Number(row.expiry) % 86400000 && {expiry_ms: Number(row.expiry)}),
    balance: row.balance || '0',
    balancetype: row.balancetype || '',
    cardid: row.cardid,
    barcodeid: row.barcodeid || '',
    barcodetype: row.barcodetype || '',
    barcodeencoding: encoding === 'UTF8' ? 'UTF-8' : encoding,
    headercolor: row.headercolor ? integer(row.headercolor, -2147483648, 2147483647) : DEFAULT_COLOR,
    starstatus: row.starstatus === '1',
    archive: row.archive === '1',
    lastused: integer(row.lastused || '0', 0, Number.MAX_SAFE_INTEGER),
    groups: [],
  };
}

function cardFields(card) {
  return {
    ...card,
    _id: card.id,
    validfrom: timestamp(card.validfrom, card.validfrom_ms),
    expiry: timestamp(card.expiry, card.expiry_ms),
    balance: card.balance || '0',
    starstatus: Number(card.starstatus),
    archive: Number(card.archive),
  };
}

// 端末固有のID、整理状態、利用履歴は復元時の照合に使わない。
// 写真は再圧縮後も照合できるため、写真だけが違う場合は同じZIPに入れる。
function backupGroup(card) {
  const row = cardFields(card);
  return JSON.stringify(contentFields.map(key => row[key]));
}

function shareUrl(card, {share_note = false, share_balance = false} = {}) {
  // 共有先に渡す値を個別に符号化し、全体をフラグメントに入れる。
  const values = cardFields(card);
  if (!share_note) values.note = '';
  if (!share_balance) {
    delete values.balance;
    delete values.balancetype;
  }
  const params = contentFields
    .filter(key => key === 'note' || (values[key] != null && values[key] !== ''))
    .map(key => key + '=' + encodeURIComponent(values[key] ?? '').replace(/%20/g, '+'))
    .join('&');
  const link = 'https://catima.app/share#' + encodeURIComponent(params);
  check(link.length <= 131072, '共有リンクが長すぎます。メモを外してお試しください。');
  return link;
}

function parseShareUrl(url) {
  const error = 'Catimaの共有リンクを確認してください。';
  check(typeof url === 'string' && url.length <= 131072, error);
  const match =
    /^https?:\/\/(?:catima\.app\/share|thelastproject\.github\.io\/Catima\/share|brarcher\.github\.io\/loyalty-card-locker\/share)\/?(?:\?([^#]*))?(?:#(.*))?$/.exec(
      url.trim(),
    );
  check(match, error);
  const row = {_id: '1'};
  try {
    // 旧形式と併記された場合もフラグメントの値を優先する。
    for (const part of [match[1], decodeURIComponent(match[2] || '')]) {
      if (!part) continue;
      for (const pair of part.split('&')) {
        const index = pair.indexOf('=');
        const key = pair.slice(0, index);
        if (index > 0 && contentFields.includes(key)) {
          row[key] = decodeURIComponent(pair.slice(index + 1).replace(/\+/g, ' '));
        }
      }
    }
  } catch {
    throw new Error(error);
  }
  check(row.note != null, error);
  return cardFrom(row);
}

function sharedCards(text) {
  const error = 'Catimaの共有リンクを確認してください。';
  check(typeof text === 'string' && text.length <= 262144, error);
  const urls = new Set(text.match(/https?:\/\/\S+/g));
  check(urls.size > 0 && urls.size <= 100, error);
  const cards = [...urls].map((url, i) => ({...parseShareUrl(url), id: i + 1}));
  return {type: 'Incoming', data: {cards, groups: []}};
}

// 引用符の中の改行や空行はメモの一部なので、行単位では分割しない。
function tables(csv, separator = ',') {
  const special = separator + '\r\n"';
  const parts = [[]];
  let i = 0;
  let count = 0;
  while (i < csv.length) {
    const row = [];
    const blank = csv[i] === '\r' || csv[i] === '\n';
    do {
      check(row.length < 64 && ++count <= MAX_FIELDS, 'CSVの項目数が多すぎます。');
      let value = '';
      if (csv[i] === '"') {
        for (;;) {
          const end = csv.indexOf('"', ++i);
          check(end >= 0);
          value += csv.slice(i, end);
          i = end + 1;
          if (csv[i] !== '"') break;
          value += '"';
        }
      } else {
        const start = i;
        while (i < csv.length && !special.includes(csv[i])) i++;
        value = csv.slice(start, i);
      }
      row.push(value);
      if (csv[i] !== separator) break;
      i++;
    } while (true);
    check(i === csv.length || csv[i] === '\r' || csv[i] === '\n');
    if (csv[i] === '\r') i++;
    if (csv[i] === '\n') i++;
    const part = parts[parts.length - 1];
    if (!blank) part.push(row);
    else if (part.length) parts.push([]);
    check(parts.length <= 5);
  }
  if (!parts[parts.length - 1].length) parts.pop();
  return parts;
}

function records(table, required) {
  const [header, ...rows] = table;
  check(required.every(key => header.includes(key)) && new Set(header).size === header.length);
  return rows.map(values => {
    check(values.length === header.length);
    const record = Object.create(null);
    header.forEach((name, index) => {
      record[name] = values[index];
    });
    return record;
  });
}

function readCsv(csv) {
  const parts = tables(csv);
  // v1はバージョン行とグループ表を持たない。
  const v1 = parts.length === 1;
  check(v1 || (parts.length === 4 && parts[0].length === 1 && parts[0][0].join(',') === '2'));
  const groups = v1 ? [] : records(parts[1], ['_id']).map(row => row._id);
  const cards = records(parts[v1 ? 0 : 2], ['_id', 'store', 'cardid']).map(cardFrom);
  const byId = new Map(cards.map(card => [card.id, card]));
  const names = new Set(groups);
  check(byId.size === cards.length && names.size === groups.length && !names.has(''));
  if (!v1) {
    const memberships = new Map();
    for (const {cardId, groupId} of records(parts[3], ['cardId', 'groupId'])) {
      const card = byId.get(integer(cardId, 1, 2147483647));
      if (!card || !names.has(groupId)) continue;
      if (!memberships.has(card)) memberships.set(card, new Set());
      memberships.get(card).add(groupId);
    }
    for (const [card, ids] of memberships) card.groups = [...ids];
  }
  return {cards, groups};
}

function csvLine(values) {
  return values
    .map(value => {
      const s = String(value ?? '');
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    })
    .join(',');
}

// 分割時はグループ表と各カードの寄与分を別々に数える。
// 引用符、改行、文字コードによるバイト数の差も保存用と同じ方法で計算する。
function csvContent(cards, groups) {
  let count = groups ? 1 + 3 + 1 + groups.length + fields.length + 2 : 0;
  for (const card of cards) {
    count += fields.length + card.groups.length * 2;
  }
  check(count <= MAX_FIELDS, 'CSVの項目数が多すぎます。');
  const lines = [];
  if (groups) {
    lines.push('2', '', '_id');
    for (const group of groups) lines.push(csvLine([group]));
    lines.push('', csvLine(fields));
  }
  for (const card of cards) {
    const row = cardFields(card);
    lines.push(csvLine(fields.map(key => row[key])));
  }
  if (groups) lines.push('', 'cardId,groupId');
  for (const card of cards) {
    for (const group of card.groups) lines.push(csvLine([card.id, group]));
  }
  const csv = strToU8(lines.join('\r\n') + '\r\n');
  check(csv.length <= MAX_TEXT, 'バックアップするデータが大きすぎます。');
  return {csv, count};
}

function encodeBackup({cards, groups}, readImage) {
  let entries = 1;
  for (const card of cards) entries += Object.keys(card.photos ?? {}).length;
  check(entries <= MAX_ENTRIES, 'バックアップする写真の枚数が多すぎます。');
  const {csv} = csvContent(cards, groups);
  const files = {'catima.csv': csv};
  const images = new Map();
  let size = csv.length;
  for (const card of cards) {
    for (const side of SIDES) {
      const key = card.photos?.[side];
      if (!key) continue;
      if (!images.has(key)) {
        const bytes = readImage?.(key);
        check(bytes && photoKey(bytes) === key, '保存した画像を確認できないため、書き出しを中止しました。');
        images.set(key, bytes);
      }
      const bytes = images.get(key);
      size += bytes.length;
      check(size <= MAX_FILE, '画像が多いため、メニューの「ZIPを保存」で分けて保存してください。');
      files[`card_${card.id}_${side}.png`] = [bytes, {level: 0}];
    }
  }
  const zip = zipSync(files);
  check(zip.length <= MAX_FILE, '容量が大きいため、メニューの「ZIPを保存」で分けて保存してください。');
  return zip;
}

function passColor(value) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return 0xff000000 | parseInt(value.slice(1), 16);
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(value);
  if (!rgb || rgb.slice(1).some(n => Number(n) > 255)) return DEFAULT_COLOR;
  return 0xff000000 | (rgb[1] << 16) | (rgb[2] << 8) | Number(rgb[3]);
}

function passTranslations(files, locale) {
  const labels = new Map();
  const language =
    locale || (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().locale) || 'ja';
  for (const lang of new Set(['en', language.split('-')[0], language])) {
    const bytes = files.get(lang + '.lproj/pass.strings');
    if (!bytes) continue;
    let text = '';
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const bom = bytes.length < 2 ? 0 : data.getUint16(0);
    if (bom === 0xfeff || bom === 0xfffe) {
      for (let i = 2; i + 2 <= bytes.length; i += 2)
        text += String.fromCharCode(data.getUint16(i, bom === 0xfffe));
    } else {
      text = strFromU8(bytes);
    }
    const pair = /("(?:\\[\s\S]|[^"\\])*")\s*=\s*("(?:\\[\s\S]|[^"\\])*")\s*;/g;
    for (let m; (m = pair.exec(text)); ) {
      try {
        labels.set(JSON.parse(m[1]), JSON.parse(m[2].replace(/\r?\n/g, '\\n')));
      } catch {
        // 未対応のエスケープは元の表記を使う。
      }
    }
  }
  return value => labels.get(value) ?? value;
}

// pass.jsonから表示用のデータだけを読む。署名やチケットの有効性は確認しない。
function readPass(pass, files, images, locale) {
  check(pass?.formatVersion === 1, '対応していないパスです。');
  const translate = passTranslations(files, locale);
  const formats = new Map([
    ['PKBarcodeFormatQR', 'QR_CODE'],
    ['PKBarcodeFormatPDF417', 'PDF_417'],
    ['PKBarcodeFormatAztec', 'AZTEC'],
    ['PKBarcodeFormatCode128', 'CODE_128'],
  ]);
  check(pass.barcodes == null || Array.isArray(pass.barcodes));
  const codes = [...(pass.barcodes || []), pass.barcode].filter(Boolean);
  const code = codes.find(c => formats.has(c.format) && typeof c.message === 'string' && c.message);
  check(code || !codes.length, '対応していないバーコードです。');
  const id = code?.altText || code?.message || pass.serialNumber;
  const store = translate(pass.logoText || pass.organizationName);
  check(typeof store === 'string' && typeof id === 'string');
  const info = pass.boardingPass || pass.coupon || pass.eventTicket || pass.storeCard || pass.generic;
  const notes = [translate(pass.description)];
  for (const key of ['headerFields', 'primaryFields', 'secondaryFields', 'auxiliaryFields', 'backFields']) {
    check(info?.[key] == null || Array.isArray(info[key]));
    for (const {label, value} of info?.[key] || []) {
      if (value != null)
        notes.push(label ? translate(label) + ' ' + translate(value) : String(translate(value)));
    }
  }
  const card = cardFrom({
    _id: '1',
    store,
    note: notes.filter(Boolean).join('\n'),
    cardid: id,
    barcodeid: code?.message !== id ? code?.message : '',
    barcodetype: formats.get(code?.format),
    barcodeencoding: code?.messageEncoding,
    headercolor: String(passColor(pass.backgroundColor)),
    validfrom: timestamp(pass.relevantDate?.slice(0, 10)),
    expiry: timestamp(pass.expirationDate?.slice(0, 10)),
    archive: pass.voided ? '1' : '0',
  });
  const logo = passLogos.find(name => files.has(name));
  if (logo) {
    const bytes = files.get(logo);
    const icon = photoKey(bytes);
    card.photos = {icon};
    images.set(icon, bytes);
  }
  return {cards: [card], groups: []};
}

function readFidMe(csv, summary) {
  const parts = tables(csv, ';');
  check(parts.length === 1);
  const rows = records(parts[0], ['Retailer', 'Reference']);
  const cards = [];
  for (const row of rows) {
    // 期限の過ぎた会員証はFidMeの書き出し時点で番号が空になることがある。
    if (!row.Reference) continue;
    const name = [row.Firstname?.trim(), row.Lastname?.trim()].filter(Boolean).join(' ');
    cards.push(
      cardFrom({
        _id: String(cards.length + 1),
        store: row.Retailer,
        cardid: row.Reference,
        note: [row.Program?.trim(), row['Added At']?.trim(), name].filter(Boolean).join('\n'),
      }),
    );
  }
  check(cards.length, 'FidMeのデータに番号のあるカードが見つかりません。');
  summary.skipped = rows.length - cards.length;
  return {cards, groups: []};
}

function readVouchers(rows) {
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 10000);
  const types = {
    CODE128: 'CODE_128',
    CODE39: 'CODE_39',
    EAN13: 'EAN_13',
    PDF417: 'PDF_417',
    QR: 'QR_CODE',
    TEXT: '',
  };
  const colors = {
    GREY: 0x888888,
    BLUE: 0x0000ff,
    GREEN: 0x00ff00,
    ORANGE: 0xffa500,
    PURPLE: 0x800080,
    RED: 0xff0000,
    YELLOW: 0xffff00,
  };
  const cards = rows.map((row, i) => {
    check(typeof row?.description === 'string' && typeof row.code === 'string');
    check(typeof row.codeType === 'string' && Object.hasOwn(types, row.codeType));
    check(typeof row.color === 'string' && Object.hasOwn(colors, row.color));
    check(
      row.expires == null ||
        (typeof row.expires === 'string' &&
          /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z?)?$/.test(row.expires)),
    );
    let balance = '0';
    if (row.balanceMilliunits != null) {
      const n = row.balanceMilliunits;
      check(Number.isSafeInteger(n));
      const digits = String(Math.abs(n)).padStart(4, '0');
      balance = (n < 0 ? '-' : '') + digits.slice(0, -3) + '.' + digits.slice(-3);
      balance = balance.replace(/\.?0+$/, '');
    } else if (!Object.hasOwn(row, 'balanceMilliunits') && row.balance != null) {
      check(Number.isFinite(row.balance));
      balance = String(row.balance);
    }
    return cardFrom({
      _id: String(i + 1),
      store: row.description,
      cardid: row.code,
      barcodetype: types[row.codeType],
      expiry: timestamp(row.expires?.slice(0, 10)),
      headercolor: String(0xff000000 | colors[row.color]),
      balance,
      balancetype: 'USD',
    });
  });
  return {cards, groups: []};
}

function decodeBackup(bytes, images = new Map(), summary = {}, locale) {
  check(
    bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= MAX_FILE,
    '64MB以下のバックアップかパスを選んでください。',
  );
  let name = 'catima.csv';
  let data = bytes;
  let files;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const formats = ['catima.csv', 'pass.json', 'loyalty_programs.csv'];
    files = readZip(bytes, path => {
      if (formats.includes(path)) return MAX_TEXT;
      if (passLogos.includes(path)) return MAX_PHOTO;
      if (/^[a-zA-Z-]{2,24}\.lproj\/pass\.strings$/.test(path)) return 256 * 1024;
      return photoName.test(path) ? MAX_PHOTO : 0;
    });
    const matches = formats.filter(path => files.has(path));
    check(matches.length === 1);
    name = matches[0];
    data = files.get(name);
  }
  check(data && data.length <= MAX_TEXT);
  // HermesでTextDecoderがない場合も、不正なUTF-8を置き換えて保存しない。
  let text;
  if (typeof TextDecoder === 'function') {
    text = new TextDecoder('utf-8', {fatal: true}).decode(data);
  } else {
    text = strFromU8(data);
    const encoded = strToU8(text);
    check(encoded.length === data.length && data.every((b, i) => b === encoded[i]));
  }
  text = text.replace(/^\uFEFF/, '');
  if (name === 'pass.json') return readPass(JSON.parse(text), files, images, locale);
  if (name === 'loyalty_programs.csv') return readFidMe(text, summary);
  if (!files && text.trimStart().startsWith('[')) return readVouchers(JSON.parse(text));
  const wallet = readCsv(text);
  if (!files) return wallet;
  const cards = new Map(wallet.cards.map(card => [String(card.id), card]));
  const pending = new Map();
  for (const [path, bytes] of files) {
    const match = photoName.exec(path);
    if (!match) continue;
    const card = cards.get(match[1]);
    check(card, '画像の保存先となるカードがありません。');
    const key = photoKey(bytes);
    (card.photos ??= {})[match[2]] = key;
    pending.set(key, bytes);
  }
  for (const [key, data] of pending) images.set(key, data);
  return wallet;
}

module.exports = {
  MAX_TEXT,
  MAX_FIELDS,
  backupGroup,
  csvContent,
  decodeBackup,
  encodeBackup,
  parseShareUrl,
  sharedCards,
  shareUrl,
};
