import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('./set-version.mjs', import.meta.url));
const manifest = 'packages/oxide-native/package.json';
const readmes = ['README.md', 'README.ja.md', 'packages/oxide-native/README.md', 'crates/oxide-native/README.md'];
const cargo = ['crates/oxide-native/Cargo.toml', 'Cargo.lock'];
const guide = 'docs/PUBLISHING.md';
const files = [manifest, 'package-lock.json', ...cargo, ...readmes, guide];

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'oxide-version-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const read = path => readFileSync(join(cwd, path), 'utf8');
  const write = (path, text) => writeFileSync(join(cwd, path), text);
  for (const path of files) {
    mkdirSync(dirname(join(cwd, path)), {recursive: true});
    write(path, readFileSync(new URL('../' + path, import.meta.url)));
  }
  const current = JSON.parse(read(manifest)).version;
  const next = current === '1.2.3' ? '1.2.4' : '1.2.3';
  const run = version => spawnSync(process.execPath, [script, version], {cwd, encoding: 'utf8'});
  return {read, write, current, next, run};
}

test('本体と同じ版番号の依存先や導入履歴を変えずに配布版を更新する', t => {
  const {read, write, current, next, run} = fixture(t);
  const lock = JSON.parse(read('package-lock.json'));
  lock.packages['node_modules/example'] = {
    version: current, resolved: 'https://example.org/example-' + current + '.tgz',
    dependencies: {other: '^' + current},
  };
  write('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
  const other = '\n[[package]]\nname = "other"\nversion = "' + current + '"\n';
  write('Cargo.lock', read('Cargo.lock') + other);
  const history = '\nCatima ' + current + '\n';
  write('README.md', read('README.md') + history);
  const before = files.map(read);
  const result = run(next);
  assert.equal(result.status, 0, result.stderr);
  lock.packages['packages/oxide-native'].version = next;
  assert.deepEqual(JSON.parse(read('package-lock.json')), lock);
  assert.equal(JSON.parse(read(manifest)).version, next);
  for (const path of cargo) assert.ok(read(path).includes('name = "oxide-native"\nversion = "' + next + '"'));
  assert.ok(read('Cargo.lock').endsWith(other));
  for (const path of readmes) {
    assert.ok(read(path).includes('oxide-native@' + next));
    assert.ok(read(path).includes('oxide-native@=' + next));
  }
  for (const path of ['README.md', 'README.ja.md']) {
    assert.ok(read(path).includes('npx oxide-native@latest init my-app'));
  }
  for (const path of ['packages/oxide-native/README.md', 'crates/oxide-native/README.md']) {
    assert.ok(read(path).includes('npx oxide-native@' + next + ' init'));
  }
  assert.ok(read('README.md').endsWith(history));
  assert.equal(read(guide).split(' v' + next).length, 4);
  assert.equal(run(current).status, 0);
  assert.deepEqual(files.map(read), before);
});

test('不正な版番号や更新前の版の不一致を検出したら書き込まない', t => {
  const {read, write, current, next, run} = fixture(t);
  const before = files.map(read);
  for (const version of ['v1.2.3', '0.02.1', '1.2.3-beta.1']) {
    assert.notEqual(run(version).status, 0);
    assert.deepEqual(files.map(read), before);
  }
  write(guide, read(guide).replace(' v' + current, ' v' + next));
  const stale = files.map(read);
  assert.notEqual(run(next).status, 0);
  assert.deepEqual(files.map(read), stale);
});

test('キャッシュから入れた依存先の版と依存条件がロックファイルに一致する', () => {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  for (const [dir, entry] of Object.entries(lock.packages)) {
    if (!dir.startsWith('node_modules/') || entry.link) continue;
    const path = join(dir, 'package.json');
    if (entry.optional && !existsSync(path)) continue;
    const installed = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(installed.version, entry.version, path);
    assert.deepEqual(installed.dependencies ?? {}, entry.dependencies ?? {}, path);
  }
});
