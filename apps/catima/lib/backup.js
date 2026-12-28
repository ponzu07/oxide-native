// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {BackupError, ProtectedBackup, MAX_FILE, MAX_ENTRIES, check} = require('./archive');
const {digest} = require('./binary');
const {MAX_PHOTO, SIDES} = require('./photos');
const {MAX_TEXT, MAX_FIELDS, backupGroup, csvContent, decodeBackup, encodeBackup} = require('./transfer');

// 大きなファイルを端末側とJS側の両方に一括で確保しない。
async function readBackup(file) {
  const size = file.size;
  check(
    Number.isSafeInteger(size) && size > 0 && size <= MAX_FILE,
    '64MB以下のバックアップを選んでください。',
  );
  const result = new Uint8Array(size);
  const handle = file.open('r');
  try {
    for (let at = 0; at < size; ) {
      const length = Math.min(1024 * 1024, size - at);
      const chunk = await handle.readBytes(length);
      check(chunk.length > 0 && chunk.length <= length);
      result.set(chunk, at);
      at += chunk.length;
    }
    check((await handle.readBytes(1)).length === 0);
    return result;
  } finally {
    handle.close();
  }
}

// 同じ会員証をCatimaで再保存したときだけ、PNGの再圧縮による重複を避ける。
// 元の画像は置き換えない。残高やメモなどの照合は通常どおりRustで行う。
async function matchPhotos(incoming, images, wallet, readImage, protection) {
  const identity = card => JSON.stringify([card.store.trim(), card.cardid]);
  const byNumber = new Map();
  for (const card of wallet.cards) {
    if (!card.photos) continue;
    const key = identity(card);
    if (!byNumber.has(key)) byNumber.set(key, new Map());
    byNumber.get(key).set(card.id, card);
  }
  for (const card of incoming.cards) {
    if (!card.photos) continue;
    const matches = byNumber.get(identity(card));
    if (!matches) continue;
    const existing = matches.get(card.id) ?? (matches.size === 1 && matches.values().next().value);
    if (!existing || SIDES.some(side => !!card.photos[side] !== !!existing.photos[side])) continue;
    for (const side of SIDES) {
      const before = existing.photos[side];
      const after = card.photos[side];
      if (before === after) continue;
      try {
        if (await protection.samePhotoAsync(readImage(before), images.get(after))) card.photos[side] = before;
      } catch {
        // 比較できない写真は異なるものとして両方残す。
      }
    }
  }
}

async function importBackup(bytes, protection, wallet, readImage, sourceUri) {
  const images = new Map();
  const summary = {};
  let data;
  try {
    data = decodeBackup(bytes, images, summary);
  } catch (e) {
    if (!(e instanceof ProtectedBackup) || !protection) throw e;
    let plain;
    try {
      plain = await protection.unprotectAsync(sourceUri);
    } catch {
      throw new BackupError('パスワードまたはZIPの内容を確認してください。');
    }
    if (plain == null) return {type: 'Cancel'};
    data = decodeBackup(plain, images, summary);
  }
  if (images.size && wallet?.cards.length && protection?.samePhotoAsync) {
    await matchPhotos(data, images, wallet, readImage, protection);
  }
  return {type: 'Incoming', data, images, ...summary};
}

async function exportBackup(state, readImage, protection) {
  const plain = encodeBackup(state.wallet, readImage);
  if (!state.protected_zip) return plain;
  check(protection, 'パスワード付きZIPはAndroidのAPKで保存できます。');
  const result = await protection.protectAsync(plain);
  if (result == null) return null;
  check(
    result instanceof Uint8Array && result.length > 0 && result.length <= MAX_FILE,
    'パスワード付きZIPの容量が大きすぎます。',
  );
  return result;
}

// 各ZIPは単独で読めるCatima形式にする。CSVの最大サイズ、圧縮・暗号化の
// 余白と各ファイルのヘッダーを見込み、写真本体を読む前に分割する。
function backupParts(wallet, imageSizes) {
  const limit = MAX_FILE - MAX_TEXT - 1024 * 1024;
  const header = csvContent([], wallet.groups);
  const textLimit = MAX_TEXT - header.csv.length;
  const fieldLimit = MAX_FIELDS - header.count;
  let sizes;
  const related = new Map();
  for (const card of wallet.cards) {
    // 同じ会員証の別IDを別々に取り込むと重複として統合される。
    const key = backupGroup(card);
    if (!related.has(key)) related.set(key, {cards: [], size: 0, count: 0});
    const block = related.get(key);
    block.cards.push(card);
    for (const id of Object.values(card.photos ?? {})) {
      sizes ??= imageSizes();
      const bytes = sizes.get(id);
      check(bytes > 0 && bytes <= MAX_PHOTO, '保存した画像を確認できないため、書き出しを中止しました。');
      block.size += bytes + 256;
      block.count++;
    }
  }
  const parts = [];
  let size = 0;
  let count = 1;
  let text = 0;
  let fields = 0;
  let cards = [];
  for (const block of related.values()) {
    check(block.size <= limit && block.count < MAX_ENTRIES, '同じ店名・番号の写真が多すぎます。');
    const rows = csvContent(block.cards);
    check(rows.csv.length <= textLimit && rows.count <= fieldLimit, '同じ店名・番号のデータが大きすぎます。');
    if (
      size + block.size > limit ||
      count + block.count > MAX_ENTRIES ||
      text + rows.csv.length > textLimit ||
      fields + rows.count > fieldLimit
    ) {
      parts.push({cards, groups: wallet.groups});
      cards = [];
      size = 0;
      count = 1;
      text = 0;
      fields = 0;
    }
    for (const card of block.cards) cards.push(card);
    size += block.size;
    count += block.count;
    text += rows.csv.length;
    fields += rows.count;
  }
  if (!parts.length) return [wallet];
  parts.push({cards, groups: wallet.groups});
  return parts;
}

async function saveBackups(state, readImage, protection, {imageSizes, confirm, directory}) {
  const parts = backupParts(state.wallet, imageSizes);
  const total = parts.length;
  const cancel = {type: 'Cancel'};
  if (total > 1 && !(await confirm(total, state.protected_zip))) return cancel;
  let folder;
  let name;
  let saved = 0;
  const prefix = 'catima-' + Date.now();
  try {
    for (const wallet of parts) {
      const data = await exportBackup({...state, wallet}, readImage, protection);
      if (!data) {
        if (!saved) return cancel;
        break;
      }
      folder ??= await directory();
      const index = String(saved + 1).padStart(String(total).length, '0');
      name = prefix + (total > 1 ? '-' + index + '-of-' + total : '') + '.zip';
      const file = folder.createFile(name, 'application/zip');
      await file.write(data);
      // 端末側で読み返し、保存済みのZIPをもう1つメモリに載せずに照合する。
      check(
        (await file.digest('SHA-256')) === digest(data),
        'バックアップの保存を確認できませんでした。保存先を確認してください。',
      );
      saved++;
    }
  } catch (error) {
    if (!saved) throw error;
  }
  check(
    saved === total,
    'ZIP' + total + '個のうち' + saved + '個のみ保存しました。全件を再度保存してください。',
  );
  return {
    type: 'Notice',
    text:
      total > 1
        ? 'ZIP' + total + '個を保存しました。復元時はすべて取り込んでください。'
        : name + 'を保存しました。',
  };
}

module.exports = {readBackup, importBackup, exportBackup, saveBackups};
