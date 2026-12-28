// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {photoKey, photoKeys} = require('./photos');

const legacyKey = 'catima-oxide.wallet.v1';

function createStorage(open, legacy) {
  let db;
  let revision;
  let keys;
  let previous;
  return {
    read() {
      db ??= open('catima-oxide.db');
      db.execSync(`
        CREATE TABLE IF NOT EXISTS wallet (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          revision INTEGER NOT NULL,
          body TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS photos (
          digest TEXT PRIMARY KEY NOT NULL,
          bytes BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS preferences (
          name TEXT PRIMARY KEY NOT NULL,
          value INTEGER NOT NULL
        );
      `);
      const row = db.getFirstSync('SELECT revision, body FROM wallet WHERE id = 1');
      previous = row ? null : (legacy.getItemSync(legacyKey) ?? null);
      const value = row?.body ?? previous;
      keys = value === null ? new Set() : photoKeys(JSON.parse(value).cards);
      revision = row?.revision ?? 0;
      return value;
    },
    readOrder() {
      return db.getFirstSync("SELECT value FROM preferences WHERE name = 'order'")?.value;
    },
    writeOrder(order) {
      db.runSync("INSERT OR REPLACE INTO preferences (name, value) VALUES ('order', ?)", order);
    },
    imageSizes() {
      // サイズだけならSQLiteはBLOB本体を読み込まない。
      const rows = db.getAllSync('SELECT digest, length(bytes) AS size FROM photos');
      return new Map(rows.map(row => [row.digest, row.size]));
    },
    readImage(key) {
      const row = db.getFirstSync('SELECT bytes FROM photos WHERE digest = ?', key);
      if (!row || photoKey(row.bytes) !== key) throw new Error('画像を読み込めませんでした。');
      return row.bytes;
    },
    write(body, wallet, pending) {
      const next = photoKeys(wallet.cards);
      db.withTransactionSync(() => {
        // 別の画面が先に同じデータを更新していたら上書きしない。
        if (!revision) {
          db.runSync('INSERT INTO wallet (id, revision, body) VALUES (1, 1, ?)', body);
        } else {
          const result = db.runSync(
            'UPDATE wallet SET body = ?, revision = revision + 1 WHERE id = 1 AND revision = ?',
            body,
            revision,
          );
          if (result.changes !== 1) throw new Error('保存データが更新されています。');
        }
        for (const key of next) {
          const bytes = pending.get(key);
          if (!bytes && keys.has(key)) continue;
          if (!bytes || photoKey(bytes) !== key) throw new Error('保存する画像がありません。');
          db.runSync(
            `INSERT INTO photos (digest, bytes) VALUES (?, ?)
             ON CONFLICT(digest) DO UPDATE SET bytes = excluded.bytes
             WHERE photos.bytes <> excluded.bytes`,
            key,
            bytes,
          );
        }
        for (const key of keys) {
          if (!next.has(key)) db.runSync('DELETE FROM photos WHERE digest = ?', key);
        }
      });
      revision++;
      keys = next;
      if (previous !== null) {
        try {
          if (legacy.getItemSync(legacyKey) === previous) legacy.removeItemSync(legacyKey);
        } catch {
          // 移行は完了している。古いコピーを消せなくても保存をやり直さない。
        }
        previous = null;
      }
    },
    close() {
      db?.closeSync();
      db = undefined;
    },
  };
}

exports.createStorage = createStorage;
