'use strict';

const assert = require('node:assert/strict');
const {execFileSync, spawn, spawnSync} = require('node:child_process');
const {EventEmitter, once} = require('node:events');
const fs = require('node:fs');
const {mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {createInterface} = require('node:readline');
const test = require('node:test');
const {buildLibrary, createBuilder} = require('../scripts/cargo');
const {createWriter} = require('../scripts/convert');
const {watchSources} = require('../scripts/watch');

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'oxide test '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  return root;
}

test('同じ内容の保存では再読込を起こさず、取り消しや出力の削除から復旧する', t => {
  const dir = workspace(t);
  const wasm = join(dir, 'app.wasm');
  const output = join(dir, 'generated', 'app.mjs');
  const convert = t.mock.fn(file => Buffer.from('js' + readFileSync(file, 'utf8')));
  const write = createWriter(output, convert);
  function save(contents) {
    writeFileSync(wasm, contents);
    const generated = write(wasm);
    assert.equal(readFileSync(output, 'utf8'), 'js' + contents);
    return generated;
  }
  save('1');
  const before = fs.statSync(output).ino;
  assert.equal(save('1'), undefined);
  assert.equal(fs.statSync(output).ino, before);
  save('2');
  save('1');
  writeFileSync(output, 'js0');
  save('1');
  rmSync(output);
  save('1');
  assert.equal(convert.mock.callCount(), 2);
  save('3');
  save('2');
  assert.equal(convert.mock.callCount(), 4);
});

test('入力と出力が合わせて4MiBを超えたら記憶しない', t => {
  const dir = workspace(t);
  const wasm = join(dir, 'app.wasm');
  const output = join(dir, 'app.mjs');
  const convert = t.mock.fn(() => Buffer.alloc(4 * 1024 * 1024 - 1));
  const write = createWriter(output, convert);
  for (const value of ['a', 'a', 'ab', 'ab', 'a']) {
    writeFileSync(wasm, value);
    write(wasm);
  }
  assert.equal(convert.mock.callCount(), 3);
});

test('変換中の差し替えと変換失敗を記憶せず、直前の正常な出力を保つ', t => {
  const dir = workspace(t);
  const wasm = join(dir, 'app.wasm');
  const output = join(dir, 'app.mjs');
  const convert = t.mock.fn(file => {
    if (readFileSync(file, 'utf8') === 'error') throw Error('変換失敗');
    if (!convert.mock.callCount()) writeFileSync(wasm, 'new');
    return readFileSync(file);
  });
  const write = createWriter(output, convert);
  writeFileSync(wasm, 'old');
  write(wasm);
  assert.equal(readFileSync(output, 'utf8'), 'new');
  writeFileSync(wasm, 'old');
  write(wasm);
  assert.equal(readFileSync(output, 'utf8'), 'old');
  writeFileSync(wasm, 'error');
  assert.throws(() => write(wasm), /変換失敗/);
  assert.throws(() => write(wasm), /変換失敗/);
  assert.equal(readFileSync(output, 'utf8'), 'old');
  assert.equal(convert.mock.callCount(), 4);
});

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

test('起動元だけの終了要求でもExpoの停止を待ち、同じアプリを再起動できる', {
  timeout: 30000, skip: process.platform === 'win32',
}, async t => {
  const cwd = workspace(t);
  const expo = join(cwd, 'node_modules/expo');
  mkdirSync(join(cwd, 'src'));
  mkdirSync(join(expo, 'bin'), {recursive: true});
  writeFileSync(join(cwd, 'Cargo.toml'),
    '[package]\nname="quit"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n');
  writeFileSync(join(cwd, 'src/lib.rs'), '#[unsafe(no_mangle)] pub extern "C" fn value() -> u32 { 1 }');
  writeFileSync(join(expo, 'package.json'), '{"name":"expo"}');
  writeFileSync(join(expo, 'bin/cli'), `
    const timer = setTimeout(() => process.exit(3), 3000);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.once(signal, () => setTimeout(() => {
        require('node:fs').writeFileSync('stopped', signal);
        clearTimeout(timer);
      }, 25));
    }
    console.log('Ready');
  `);
  const cli = [process.execPath, require.resolve('../scripts/cli'), 'start'];
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP', 'shell']) {
    const wrapped = signal === 'shell';
    const stop = wrapped ? 'SIGTERM' : signal;
    // npmが起動したシェルにだけ終了要求が届く場合も確認する。
    const [command, ...args] = wrapped ? ['sh', '-c', '"$@"; :', 'sh', ...cli] : cli;
    const child = spawn(command, args, {
      cwd, env: {...process.env, CI: '1', npm_lifecycle_event: wrapped ? 'start' : ''}, signal: t.signal,
    });
    const exit = once(child, 'exit');
    let errors = '';
    child.stderr.on('data', data => { errors += data; });
    for await (const line of createInterface({input: child.stdout})) {
      if (line === 'Ready') assert.ok(child.kill(stop));
    }
    const [code, reason] = await exit;
    assert.equal(reason, stop, errors);
    assert.equal(code, null);
    assert.equal(readFileSync(join(cwd, 'stopped'), 'utf8'), stop);
  }
});

test('復元したコードの修正待ちで終了したら作業用の出力を片付ける', {
  timeout: 30000, skip: process.platform === 'win32',
}, async t => {
  const cwd = workspace(t);
  const temporary = workspace(t);
  const env = {...process.env, TMPDIR: temporary, CARGO_TARGET_DIR: join(cwd, 'target'), CI: 'false'};
  const cli = require.resolve('../scripts/cli');
  const entry = join(cwd, 'src/lib.rs');
  mkdirSync(join(cwd, 'src'));
  mkdirSync(join(cwd, 'node_modules/expo/bin'), {recursive: true});
  writeFileSync(join(cwd, 'node_modules/expo/package.json'), '{"name":"expo"}');
  writeFileSync(join(cwd, 'node_modules/expo/bin/cli'), 'throw Error("古い出力でExpoを起動しました");');
  writeFileSync(join(cwd, 'Cargo.toml'),
    '[package]\nname="restore"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n');
  writeFileSync(entry, '#[unsafe(no_mangle)] pub extern "C" fn step() -> u32 { 1 }');
  execFileSync(process.execPath, [cli, 'build'], {cwd, env, stdio: 'pipe'});
  const output = join(cwd, 'generated/app.mjs');
  const saved = readFileSync(output);
  writeFileSync(entry, 'compile_error!("restore failed");');
  fs.utimesSync(entry, 1000000000, 1000000000);
  const child = spawn(process.execPath, [cli, 'start'], {cwd, env, signal: t.signal});
  const done = once(child, 'close');
  let errors = '';
  child.stderr.on('data', data => { errors += data; });
  const caches = () => fs.readdirSync(temporary).filter(name => name.startsWith('oxide-native-'));
  for await (const line of createInterface({input: child.stdout})) {
    if (line.startsWith('Waiting')) {
      assert.equal(caches().length, 1);
      assert.ok(child.kill('SIGTERM'));
    }
  }
  assert.deepEqual(await done, [null, 'SIGTERM'], errors);
  assert.match(errors, /restore failed/);
  assert.deepEqual(caches(), []);
  assert.deepEqual(readFileSync(output), saved);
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
  // Rust側の変更監視が動いていても、Expoが監視を開始した時点で枠が尽きることがある。
  const limit = join(cwd, 'limit.cjs');
  writeFileSync(limit, `
    if (process.argv[1]?.endsWith(require('node:path').join('expo', 'bin', 'cli'))) {
      require('node:fs').watch = path => {
        if (path === 'denied') throw Object.assign(new Error('denied'), {code: 'EACCES'});
        throw Object.assign(new Error('limit'), {code: 'EMFILE'});
      };
    }
  `);
  writeFileSync(join(expo, 'bin/cli'), `
    const {readFileSync, watch} = require('node:fs');
    require('node:assert/strict').throws(() => watch('denied'), {code: 'EACCES'});
    const initial = readFileSync('generated/app.mjs', 'utf8');
    if (initial === 'old build') process.exit(2);
    const watcher = watch('generated', {persistent: true}, (event, file) => {
      if (file === 'app.mjs' && readFileSync('generated/app.mjs', 'utf8') !== initial) watcher.close();
    });
    watcher.once('close', () => console.log('Expo refreshed'));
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
  env.NODE_OPTIONS = (env.NODE_OPTIONS || '') + ' --require ' + JSON.stringify(limit);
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
    } else if (line === 'Expo refreshed') {
      steps.push('refreshed');
    } else if (line.startsWith('Expo ')) {
      steps.push(line);
      writeFileSync(image, Buffer.of(9));
    } else if (line.startsWith('Rust → JS')) {
      steps.push('built');
    }
  }
  assert.deepEqual(await exit, [0, null], errors);
  assert.match(errors, /画像.bin/);
  assert.match(errors, /File watching unavailable in Expo \(EMFILE\)/);
  assert.deepEqual(steps, ['waiting', 'waiting', 'built', 'Expo start --go --port 8123', 'built', 'refreshed']);
});

for (const change of ['編集', '削除', 'エラーの修正']) {
  test('初回ビルド中の' + change + 'をExpoの起動前に反映する', t => {
    const root = workspace(t);
    const manifest = join(root, 'Cargo.toml');
    const entry = join(root, 'src/lib.rs');
    const asset = join(root, '埋め込み.txt');
    const wasm = join(root, 'target/wasm32-unknown-unknown/release/app.wasm');
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'target/wasm32-unknown-unknown/release'), {recursive: true});
    writeFileSync(manifest, '[workspace]\n');
    writeFileSync(entry, '');
    writeFileSync(asset, '変更前');
    const built = [];
    const started = [];
    t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
    t.mock.method(console, 'error', () => {});
    const watch = watchSources(manifest, () => {
      const text = fs.existsSync(asset) ? readFileSync(asset, 'utf8') : '削除済み';
      built.push(text);
      const inputs = text === '削除済み' ? [entry] : [entry, asset];
      writeFileSync(wasm.replace(/\.wasm$/, '.d'),
        'app.wasm: ' + inputs.map(path => path.replaceAll(' ', '\\ ')).join(' '));
      if (built.length === 1) {
        // コンパイル開始後、依存ファイルの監視が始まる前にエディターが保存する。
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        if (change === '削除') rmSync(asset);
        else writeFileSync(asset, '変更後');
        if (change === 'エラーの修正') {
          throw Object.assign(new Error('修正前のエラー'), {watchInputs: new Set([asset])});
        }
      }
      return {sources: [manifest, entry], wasm};
    }, {onReady: () => started.push(built.at(-1))});
    t.after(() => watch.close());
    t.mock.timers.tick(250);
    t.mock.timers.tick(2000);
    const updated = change === '削除' ? '削除済み' : '変更後';
    assert.deepEqual(started, [updated]);
    assert.deepEqual(built, ['変更前', updated]);
  });
}

for (const step of ['起動後', '初回エラーの修正後']) {
  test(step + 'のビルドで追加した埋め込みファイルの保存を取りこぼさない', t => {
    const root = workspace(t);
    const manifest = join(root, 'Cargo.toml');
    const entry = join(root, 'src/lib.rs');
    const asset = join(root, '画像/見本.txt');
    const wasm = join(root, 'target/wasm32-unknown-unknown/release/app.wasm');
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, '画像'));
    mkdirSync(join(root, 'target/wasm32-unknown-unknown/release'), {recursive: true});
    writeFileSync(manifest, '[workspace]\n');
    writeFileSync(entry, '');
    writeFileSync(asset, '保存前');
    t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
    for (const key of ['warn', 'log', 'error']) t.mock.method(console, key, () => {});
    t.mock.method(fs, 'watch', () => { throw Object.assign(new Error('limit'), {code: 'EMFILE'}); });
    const built = [];
    const started = [];
    const watcher = watchSources(manifest, () => {
      built.push(built.length ? readFileSync(asset, 'utf8') : '初回');
      if (built.length === 1 && step === '初回エラーの修正後') {
        throw Object.assign(new Error('失敗'), {watchInputs: new Set([entry])});
      }
      const inputs = built.length === 1 ? [entry] : [entry, asset];
      writeFileSync(wasm.replace(/\.wasm$/, '.d'),
        'app.wasm: ' + inputs.map(path => path.replaceAll(' ', '\\ ')).join(' '));
      if (built.length === 2) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        writeFileSync(asset, '保存後');
      }
      return {sources: [manifest, entry], wasm};
    }, {onReady: () => started.push(built.at(-1))});
    t.after(() => watcher.close());
    writeFileSync(entry, '変更');
    for (let i = 0; i < 5; i++) t.mock.timers.tick(500);
    assert.deepEqual(built, ['初回', '保存前', '保存後']);
    assert.deepEqual(started, [step === '起動後' ? '初回' : '保存後']);
  });
}

for (const code of ['EMFILE', 'ENOSPC']) {
  test(`監視の上限(${code})でもRustの変更だけを反映し、終了時に監視を止める`, t => {
    const root = workspace(t);
    const manifest = join(root, 'Cargo.toml');
    const entry = join(root, 'src/lib.rs');
    const module = join(root, 'src/子/mod.rs');
    mkdirSync(join(root, 'src/子'), {recursive: true});
    mkdirSync(join(root, 'target'));
    writeFileSync(entry, '');
    const limit = Object.assign(new Error('watch limit'), {code});
    const native = new EventEmitter();
    native.close = t.mock.fn();
    const warn = t.mock.method(console, 'warn', () => {});
    t.mock.method(fs, 'watch', () => {
      if (code === 'EMFILE') throw limit;
      return native;
    });
    t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
    let editDuringBuild;
    const build = t.mock.fn(() => {
      editDuringBuild?.();
      editDuringBuild = undefined;
      return {sources: [manifest, entry]};
    });
    const watcher = watchSources(manifest, build);
    t.after(() => watcher.close());
    if (code === 'ENOSPC') {
      native.emit('error', limit);
      assert.ok(native.close.mock.callCount() > 0);
    }
    const advance = () => {
      t.mock.timers.tick(1000);
      t.mock.timers.tick(200);
    };
    advance();
    const initial = build.mock.callCount();
    writeFileSync(join(root, 'target/output.rs'), 'ignored');
    writeFileSync(join(root, 'src/notes.txt'), 'ignored');
    advance();
    assert.equal(build.mock.callCount(), initial);
    writeFileSync(module, 'pub fn first() {}');
    advance();
    assert.equal(build.mock.callCount(), initial + 1);
    renameSync(module, entry);
    advance();
    assert.equal(build.mock.callCount(), initial + 2);
    assert.equal(warn.mock.callCount(), 1);
    for (const update of [
      () => writeFileSync(entry, 'pub fn revised() {}'),
      () => writeFileSync(module, 'pub fn added() {}'),
      () => rmSync(module),
    ]) {
      const before = build.mock.callCount();
      editDuringBuild = update;
      writeFileSync(entry, 'pub fn next() {}');
      advance();
      advance();
      advance();
      assert.equal(build.mock.callCount(), before + 2);
    }
    watcher.close();
    writeFileSync(entry, 'pub fn last() {}');
    advance();
    assert.equal(build.mock.callCount(), initial + 8);
  });
}

test('監視対象にアクセスできない場合はエラーをそのまま返す', t => {
  const manifest = join(workspace(t), 'Cargo.toml');
  const denied = Object.assign(new Error('denied'), {code: 'EACCES'});
  t.mock.method(fs, 'watch', () => { throw denied; });
  assert.throws(() => watchSources(manifest, () => ({sources: [manifest]})), denied);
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

test('古い日時で戻した本体やローカル依存を反映し、再ビルド後も元の出力を残す', t => {
  const dir = workspace(t);
  const builder = createBuilder('wasm32-unknown-unknown', 'cdylib');
  const entry = join(dir, 'src/lib.rs');
  const source = join(dir, 'dep/src/lib.rs');
  const value = join(dir, 'shared data/数字.inc');
  const app = n => `#[unsafe(no_mangle)] pub extern "C" fn step()->u32 { ${n}+dep::OFFSET }`;
  const dep = n => `pub const OFFSET:u32=${n}+include!("../../shared data/数字.inc");`;
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'dep/src'), {recursive: true});
  mkdirSync(join(dir, 'shared data'));
  writeFileSync(join(dir, 'Cargo.toml'),
    '[package]\nname="numbers"\nversion="0.1.0"\nedition="2024"\n[lib]\ncrate-type=["cdylib"]\n' +
    '[dependencies]\ndep={path="dep"}\n');
  writeFileSync(join(dir, 'dep/Cargo.toml'), '[package]\nname="dep"\nversion="0.1.0"\nedition="2024"\n');
  writeFileSync(entry, app(1));
  writeFileSync(source, dep(20));
  writeFileSync(value, '300');
  const old = new Date('2003-01-01T00:00:00Z');
  function restore(file, content) {
    writeFileSync(file + '.tmp', content);
    fs.utimesSync(file + '.tmp', old, old);
    renameSync(file + '.tmp', file);
  }
  function build(expected) {
    const wasm = builder.build(new Set());
    const module = new WebAssembly.Module(readFileSync(wasm));
    assert.equal(new WebAssembly.Instance(module).exports.step(), expected);
    return wasm;
  }
  const cwd = process.cwd();
  const saved = process.env.CARGO_TARGET_DIR;
  try {
    process.chdir(dir);
    process.env.CARGO_TARGET_DIR = join(dir, 'original output');
    const original = build(321);
    const bytes = readFileSync(original);
    assert.equal(build(321), original);
    restore(entry, app(2));
    const changed = build(322);
    assert.notEqual(changed, original);
    assert.equal(fs.statSync(entry).mtimeMs, old.getTime());
    // アプリだけを再コンパイルしても、依存先が埋め込む値は古いままになり得る。
    restore(value, '600');
    writeFileSync(entry, app(3));
    const updated = build(623);
    assert.equal(build(623), updated);
    if (changed !== updated) assert.ok(!fs.existsSync(changed));
    builder.close();
    assert.ok(!fs.existsSync(updated));
    assert.deepEqual(readFileSync(original), bytes);
    restore(source, dep(50));
    build(653);
    for (const file of [source, value]) assert.equal(fs.statSync(file).mtimeMs, old.getTime());
  } finally {
    builder.close();
    process.chdir(cwd);
    if (saved === undefined) delete process.env.CARGO_TARGET_DIR;
    else process.env.CARGO_TARGET_DIR = saved;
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
