import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';

const next = process.argv[2];
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
assert.ok(process.argv.length === 3 && stable.test(next), 'node scripts/set-version.mjsに安定版の版番号を1つ指定してください');

const read = path => readFileSync(path, 'utf8');
const manifest = 'packages/oxide-native/package.json';
const pkg = JSON.parse(read(manifest));
assert.equal(pkg.name, 'oxide-native');
const current = pkg.version;
assert.match(current, stable);
const changes = new Map();

function update(path, pattern, minimum = 1, maximum = minimum) {
  let count = 0;
  const text = read(path).replace(pattern, (_, prefix, version) => {
    assert.equal(version, current, path + 'の版が本体と一致しません');
    count++;
    return prefix + next;
  });
  assert.ok(count >= minimum && count <= maximum, path + 'の更新箇所を確認してください');
  changes.set(path, text);
}

update(manifest, /^(  "version": ")([^"]+)(?=")/gm);
const lockPath = 'package-lock.json';
const source = read(lockPath);
const lock = JSON.parse(source);
const own = lock.packages['packages/oxide-native'];
assert.equal(own.version, current, 'npmのロックファイルを確認してください');
own.version = next;
const formatted = JSON.stringify(lock, null, 2) + '\n';
changes.set(lockPath, source.includes('\r\n') ? formatted.replaceAll('\n', '\r\n') : formatted);

for (const path of ['crates/oxide-native/Cargo.toml', 'Cargo.lock']) {
  update(path, /^(name = "oxide-native"\r?\nversion = ")([^"]+)(?=")/gm);
}
for (const path of ['README.md', 'README.ja.md']) {
  update(path, /(\b(?:npm install --save-exact|cargo add) oxide-native@=?)([\w.+-]+)/g, 2);
}
for (const path of ['packages/oxide-native/README.md', 'crates/oxide-native/README.md']) {
  update(path, /(\b(?:npm install --save-exact|npx|cargo add) oxide-native@=?)([\w.+-]+)/g, 3, Infinity);
}
update('docs/PUBLISHING.md', /^((?:npm run check:release --|gh workflow run publish\.yml --ref) v)(\S+)/gm, 3);

for (const [path, text] of changes) writeFileSync(path, text);
console.log('oxide-nativeを' + current + 'から' + next + 'に更新しました。');
