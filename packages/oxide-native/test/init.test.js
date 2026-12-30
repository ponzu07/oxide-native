'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {version} = require('../package.json');

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'oxide テスト '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const run = (...args) => spawnSync(process.execPath, [require.resolve('../scripts/cli'), 'init', ...args], {
    cwd: root, encoding: 'utf8', env: {...process.env, PATH: ''},
  });
  const read = file => readFileSync(join(root, file), 'utf8');
  return {root, run, read};
}

test('依存先をインストールせずに両OSのアプリを作り、npmとRustの版を揃える', t => {
  const {root, run, read} = sandbox(t);
  const result = run('新規/My App');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /npm install/);
  const base = '新規/My App/';
  const pkg = JSON.parse(read(base + 'package.json'));
  const {expo} = JSON.parse(read(base + 'app.json'));
  assert.equal(pkg.name, 'my-app');
  assert.equal(pkg.private, true);
  assert.equal(pkg.dependencies['oxide-native'], version);
  assert.equal(pkg.scripts.start, 'oxide-native start');
  assert.equal(pkg.scripts.test, 'cargo test --lib');
  assert.match(result.stdout, /npm test/);
  assert.match(read(base + pkg.main), /register\(__DEV__/);
  assert.equal(expo.slug, 'my-app');
  assert.equal(expo.name, 'My App');
  assert.deepEqual(expo.plugins, ['oxide-native']);
  assert.match(expo.android.package, /^com\.example\.[a-z][a-z0-9]*$/);
  assert.equal(expo.ios.bundleIdentifier, expo.android.package);
  const manifest = read(base + 'Cargo.toml');
  assert.ok(manifest.includes('oxide-native = "=' + version + '"'));
  assert.match(manifest, /crate-type = \["cdylib", "staticlib"\]/);
  assert.match(read(base + 'src/lib.rs'), /oxide_native::app!/);
  assert.match(read(base + '.gitignore'), /generated\//);
  assert.deepEqual(readdirSync(join(root, base)).sort(),
    ['.gitignore', 'Cargo.toml', 'app.json', 'index.js', 'package.json', 'src']);
});

test('フォームとカウンターを作成し、ひな形の指定が違う場合は何も作らない', t => {
  const {root, run, read} = sandbox(t);
  for (const name of ['unknown', '../form', '']) {
    const result = run('app', '--template', name);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--template form/);
    assert.deepEqual(readdirSync(root), []);
  }
  assert.equal(run('cards', '--template', 'form').status, 0);
  assert.match(read('cards/src/lib.rs'), /focus_next\(\)/);
  assert.match(read('cards/src/lib.rs'), /on_submit\(Msg::Preview\)/);
  assert.equal(run('example', '--template', 'counter').status, 0);
  assert.equal(run('standard').status, 0);
  assert.equal(read('example/src/lib.rs'), read('standard/src/lib.rs'));
  for (const dir of ['example', 'cards']) {
    assert.ok(!JSON.parse(read(dir + '/package.json')).dependencies['expo-sqlite']);
  }
});

test('メモのひな形では端末に本文を保存し、別のアプリと保存先を分ける', t => {
  const {run, read} = sandbox(t);
  for (const dir of ['本棚', '予定']) {
    const result = run(dir, '--template', 'notes');
    assert.equal(result.status, 0, result.stderr);
    const {dependencies} = JSON.parse(read(dir + '/package.json'));
    assert.match(dependencies['expo-sqlite'], /^58\./);
    assert.match(read(dir + '/src/lib.rs'), /text_area\(/);
    const entry = read(dir + '/index.js');
    assert.match(entry, /expo-sqlite\/kv-store/);
    assert.match(entry, /saveOnEdit: true/);
    assert.ok(entry.includes(JSON.parse(read(dir + '/app.json')).expo.slug));
  }
  assert.notEqual(read('本棚/index.js'), read('予定/index.js'));
});

test('空のディレクトリに作成し、同じ場所での再実行は既存のファイルを残す', t => {
  const {root, run, read} = sandbox(t);
  assert.equal(run('.').status, 0);
  writeFileSync(join(root, 'src/lib.rs'), '編集中');
  const retry = run('.');
  assert.equal(retry.status, 1);
  assert.match(retry.stderr, /empty/);
  assert.equal(read('src/lib.rs'), '編集中');
});

test('日本語のアプリ名を保ち、英数字だけでは区別できないアプリも別々にインストールできる', t => {
  const {run, read} = sandbox(t);
  const identifiers = new Set();
  const slugs = new Set();
  for (const name of ['図書館📚', '書店', '図書館2', '書店2', 'my-app', 'myapp']) {
    assert.equal(run(name).status, 0);
    const {expo} = JSON.parse(read(name + '/app.json'));
    assert.equal(expo.name, name);
    assert.match(expo.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(expo.android.package, expo.ios.bundleIdentifier);
    assert.ok(!identifiers.has(expo.android.package));
    assert.ok(!slugs.has(expo.slug));
    identifiers.add(expo.android.package);
    slugs.add(expo.slug);
  }
});

test('引数の間違い、ファイル、隠しファイルがあるディレクトリには書き込まない', t => {
  const {root, run, read} = sandbox(t);
  mkdirSync(join(root, 'used'));
  writeFileSync(join(root, 'used/.env'), 'keep');
  for (const args of [[], ['--typo'], ['app', 'extra'], ['used'], ['used/.env']]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.doesNotMatch(result.stderr, /at Object\./);
  }
  assert.deepEqual(readdirSync(root), ['used']);
  assert.deepEqual(readdirSync(join(root, 'used')), ['.env']);
  assert.equal(read('used/.env'), 'keep');
});

test('出力先のシンボリックリンクをたどらない', t => {
  const {root, run} = sandbox(t);
  const shared = join(root, 'shared');
  mkdirSync(shared);
  symlinkSync(shared, join(root, 'alias'), 'junction');
  assert.equal(run('alias').status, 1);
  assert.deepEqual(readdirSync(shared), []);
});
