'use strict';

const assert = require('node:assert/strict');
const {execFileSync, spawn, spawnSync} = require('node:child_process');
const {EventEmitter, once} = require('node:events');
const {mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {createInterface} = require('node:readline');
const test = require('node:test');
const {buildLibrary} = require('../scripts/cargo');
const {watchSources} = require('../scripts/watch');

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'oxide test '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  return root;
}

test('アプリの外でもバージョンと使い方を確認できる', t => {
  const cwd = workspace(t);
  const run = arg => spawnSync(process.execPath, [require.resolve('../scripts/cli'), arg], {
    cwd, encoding: 'utf8',
  });
  assert.equal(run('--version').stdout.trim(), require('../package.json').version);
  assert.match(run('--help').stdout, /oxide-native build/);
  const missing = run('build');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Cargo.toml/);
});

test('初回のコンパイル失敗から復帰し、アプリのExpoを一度だけ起動する', {timeout: 30000}, async t => {
  const cwd = workspace(t);
  const expo = join(cwd, 'node_modules/expo');
  const output = join(cwd, 'generated/app.mjs');
  const external = join(cwd, 'shared/code.rs');
  const assets = join(cwd, 'assets/ja');
  const image = join(assets, '画像.bin');
  for (const dir of ['src', 'shared', 'generated', 'node_modules/expo/bin']) mkdirSync(join(cwd, dir), {recursive: true});
  writeFileSync(join(cwd, 'Cargo.toml'),
    '[package]\nname="first"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n');
  writeFileSync(join(cwd, 'src/lib.rs'), '#[path="../shared/code.rs"] mod code;\n' +
    '#[unsafe(no_mangle)] pub extern "C" fn step() -> u32 { code::value() }');
  writeFileSync(external, 'pub fn value() -> u32 { "error" }');
  writeFileSync(output, 'old build');
  writeFileSync(join(expo, 'package.json'), '{"name":"expo"}');
  writeFileSync(join(expo, 'bin/cli'), `
    const {watch, readFileSync} = require('node:fs');
    const initial = readFileSync('generated/app.mjs', 'utf8');
    if (initial === 'old build') process.exit(2);
    const watcher = watch('generated', () => {
      if (readFileSync('generated/app.mjs', 'utf8') !== initial) watcher.close();
    });
    setTimeout(() => process.exit(3), 10000).unref();
    console.log('Expo ' + process.argv.slice(2).join(' '));
  `);
  const cli = require.resolve('../scripts/cli');
  const env = {...process.env};
  delete env.CI;
  for (const command of ['build', 'start']) {
    const result = spawnSync(process.execPath, [cli, command], {
      cwd, env: command === 'start' ? {...env, CI: '1'} : env, encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /code.rs/);
    assert.doesNotMatch(result.stdout, /Waiting|Expo/);
  }
  const child = spawn(process.execPath, [cli, 'start', '--port', '8123'], {cwd, env, signal: t.signal});
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk; });
  const exit = once(child, 'close');
  const steps = [];
  for await (const line of createInterface({input: child.stdout})) {
    if (line.startsWith('Waiting')) {
      steps.push('waiting');
      assert.equal(readFileSync(output, 'utf8'), 'old build');
      if (steps.length === 1) {
        writeFileSync(external, 'pub fn value() -> u32 { include_bytes!("../assets/ja/画像.bin")[0] as u32 }');
      } else {
        mkdirSync(assets, {recursive: true});
        writeFileSync(image, Buffer.of(7));
      }
    } else if (line.startsWith('Expo ')) {
      steps.push(line);
      writeFileSync(image, Buffer.of(9));
    } else if (line.startsWith('Rust → JS')) {
      steps.push('built');
    }
  }
  assert.deepEqual(await exit, [0, null], errors);
  assert.match(errors, /画像.bin/);
  assert.deepEqual(steps, ['waiting', 'waiting', 'built', 'Expo start --go --port 8123', 'built']);
});

test('ワークスペースの設定とローカル依存先を監視し、エラー後の再保存で復帰する', {timeout: 15000}, async t => {
  const root = workspace(t);
  const manifest = join(root, 'Cargo.toml');
  const src = join(root, 'app', 'src');
  const other = join(root, 'shared', 'src');
  mkdirSync(src, {recursive: true});
  mkdirSync(other, {recursive: true});
  const sources = new Set([join(root, 'app', 'Cargo.toml'), join(src, 'lib.rs')]);
  const events = new EventEmitter();
  let fail = false;
  const report = t.mock.method(console, 'error', message => events.emit('failed', message));
  const watcher = watchSources(manifest, () => {
    if (fail) throw new Error('test failure');
    events.emit('rebuilt');
    return {sources: [...sources, join(root, 'shared', 'Cargo.toml'), join(other, 'lib.rs')]};
  });
  try {
    const save = async file => {
      const next = once(events, fail ? 'failed' : 'rebuilt', {signal: t.signal});
      writeFileSync(file + '.tmp', 'updated');
      renameSync(file + '.tmp', file);
      return next;
    };
    await save(manifest);
    await save(join(other, 'lib.rs'));
    fail = true;
    assert.deepEqual(await save(join(src, 'lib.rs')), ['test failure']);
    fail = false;
    await save(join(src, 'lib.rs'));
    assert.equal(report.mock.callCount(), 1);
  } finally {
    watcher.close();
  }
});

test('埋め込んだファイルの追加やフォルダーごとの置き換えで再ビルドする', {timeout: 30000}, async t => {
  const project = workspace(t);
  const root = join(project, 'app');
  const manifest = join(root, 'Cargo.toml');
  const entry = join(root, 'src', 'lib.rs');
  const modules = join(root, 'shared data');
  const modulePath = join(modules, 'numbers', 'number.rs');
  const notice = join(project, 'labels', 'お知らせ #1.txt');
  const image = join(root, 'src', 'image.bin');
  const wasm = join(root, 'target', 'wasm32-unknown-unknown', 'release', 'sample.wasm');
  mkdirSync(join(root, 'src'), {recursive: true});
  mkdirSync(join(modules, 'numbers'), {recursive: true});
  mkdirSync(join(project, 'labels'));
  writeFileSync(manifest,
    '[package]\nname="sample"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n');
  writeFileSync(entry, '#[path="../shared data/numbers/number.rs"] mod number;\n' +
    '#[unsafe(no_mangle)] pub extern "C" fn step() -> u32 { number::STEP + ' +
    'include_str!("../../labels/お知らせ #1.txt").len() as u32 + include_bytes!("image.bin")[0] as u32 }');
  writeFileSync(modulePath, 'pub const STEP: u32 = 7;');
  writeFileSync(notice, '');
  writeFileSync(image, Buffer.of(0));
  const events = new EventEmitter();
  function build() {
    execFileSync('cargo', ['build', '--offline', '--quiet', '--release', '--target-dir', 'target',
      '--target', 'wasm32-unknown-unknown'], {cwd: root, stdio: 'pipe'});
    const module = new WebAssembly.Module(readFileSync(wasm));
    events.emit('compiled', new WebAssembly.Instance(module).exports.step());
    return {sources: [manifest, entry], wasm};
  }
  const initial = once(events, 'compiled', {signal: t.signal});
  const watcher = watchSources(manifest, build);
  async function rebuild(save, expected) {
    const result = once(events, 'compiled', {signal: t.signal});
    save();
    assert.deepEqual(await result, [expected]);
  }
  try {
    assert.deepEqual(await initial, [7]);
    for (const [file, content, expected] of [
      [modulePath, 'pub const STEP: u32 = 12;', 12],
      [notice, 'OK', 14],
      [image, Buffer.of(5), 19],
    ]) {
      await rebuild(() => {
        writeFileSync(file + '.tmp', content);
        renameSync(file + '.tmp', file);
      }, expected);
    }
    const labels = join(project, 'labels');
    await rebuild(() => {
      renameSync(labels, labels + '.old');
      mkdirSync(labels);
      writeFileSync(notice, 'Hello');
    }, 22);
    await rebuild(() => writeFileSync(notice, 'Hi!'), 20);
    await rebuild(() => {
      renameSync(modules, modules + '.old');
      mkdirSync(join(modules, 'numbers'), {recursive: true});
      writeFileSync(modulePath, 'pub const STEP: u32 = 15;');
    }, 23);

    // Rust側を先に保存し、コンパイルに失敗してから埋め込む画像を用意する。
    t.mock.method(console, 'error', message => events.emit('failed', message));
    const failed = once(events, 'failed', {signal: t.signal});
    writeFileSync(entry, readFileSync(entry, 'utf8').replace('image.bin', '次の画像.bin'));
    assert.match((await failed)[0], /次の画像/);
    await rebuild(() => writeFileSync(join(root, 'src', '次の画像.bin'), Buffer.of(7)), 25);
  } finally {
    watcher.close();
  }
});

test('srcの外に後から用意した埋め込みファイルをRustの再保存なしで反映する', {timeout: 30000}, async t => {
  const project = workspace(t);
  const root = join(project, 'mobile');
  const app = join(root, 'app');
  const manifest = join(root, 'Cargo.toml');
  const entry = join(app, 'src/lib.rs');
  const images = join(project, 'assets/ja/icons');
  const image = join(images, '見本 1.bin');
  mkdirSync(join(app, 'src'), {recursive: true});
  writeFileSync(manifest, '[workspace]\nmembers=["app"]\nresolver="3"\n');
  writeFileSync(join(app, 'Cargo.toml'),
    '[package]\nname="wallet"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n');
  const save = code => writeFileSync(entry, `#[unsafe(no_mangle)] pub extern "C" fn step()->u32 { ${code} }`);
  const events = new EventEmitter();
  function build() {
    const cwd = process.cwd();
    const sources = new Set();
    try {
      process.chdir(app);
      const wasm = buildLibrary('wasm32-unknown-unknown', 'cdylib', sources);
      const module = new WebAssembly.Module(readFileSync(wasm));
      events.emit('compiled', new WebAssembly.Instance(module).exports.step());
      return {sources, wasm};
    } finally {
      process.chdir(cwd);
    }
  }
  t.mock.method(console, 'error', () => events.emit('failed'));
  save('1');
  const watcher = watchSources(manifest, build);
  try {
    const failed = once(events, 'failed', {signal: t.signal});
    save('include_bytes!("../../../assets/ja/icons/見本 1.bin")[0] as u32');
    await failed;
    const added = once(events, 'compiled', {signal: t.signal});
    mkdirSync(images, {recursive: true});
    writeFileSync(image, Buffer.of(7));
    assert.deepEqual(await added, [7]);
    const edited = once(events, 'compiled', {signal: t.signal});
    writeFileSync(image, Buffer.of(9));
    assert.deepEqual(await edited, [9]);
  } finally {
    watcher.close();
  }
});

test('新しい依存先の初回ビルドに失敗しても、依存先の修正だけで再試行する', {timeout: 15000}, async t => {
  const root = workspace(t);
  const app = join(root, 'app');
  const manifest = join(app, 'Cargo.toml');
  for (const name of ['app', 'shared']) {
    mkdirSync(join(root, name, 'src'), {recursive: true});
    writeFileSync(join(root, name, 'src/lib.rs'), '');
    writeFileSync(join(root, name, 'Cargo.toml'),
      `[package]\nname="${name}"\nversion="0.1.0"\nedition="2024"\n` +
      (name === 'app' ? '[dependencies]\nshared={path="../shared"}\n' : ''));
  }
  execFileSync('cargo', ['generate-lockfile', '--offline', '--quiet'], {cwd: app});
  const events = new EventEmitter();
  t.mock.method(console, 'error', () => events.emit('failed'));
  let fail = false;
  const watcher = watchSources(manifest, () => {
    if (fail) throw new Error('test failure');
    events.emit('rebuilt');
    return {sources: [manifest]};
  });
  try {
    fail = true;
    const failed = once(events, 'failed', {signal: t.signal});
    writeFileSync(join(app, 'build.rs'), 'fn main() {}');
    await failed;
    fail = false;
    const rebuilt = once(events, 'rebuilt', {signal: t.signal});
    writeFileSync(join(root, 'shared/src/lib.rs'), 'pub fn fixed() {}');
    await rebuilt;
  } finally {
    watcher.close();
  }
});
