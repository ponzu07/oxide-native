'use strict';

const assert = require('node:assert/strict');
const {execFileSync, spawnSync} = require('node:child_process');
const {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {version} = require('../package.json');

function doctor(cwd, env = {}, ...options) {
  const result = spawnSync(process.execPath, [require.resolve('../scripts/cli'), 'doctor', ...options], {
    cwd, encoding: 'utf8', env: {...process.env, ...env},
  });
  assert.ifError(result.error);
  assert.doesNotMatch(result.stderr, /\n    at /);
  return result;
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'oxide doctor '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const dir = join(root, 'アプリ');
  const app = join(dir, 'mobile');
  const other = join(dir, 'other');
  const lock = join(dir, 'Cargo.lock');
  const write = (path, data) => writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  mkdirSync(dir);
  write(join(dir, 'Cargo.toml'), '[workspace]\nmembers=["mobile","other"]\nresolver="3"\n');
  function library(path, name, version, dependencies = '') {
    mkdirSync(join(path, 'src'), {recursive: true});
    write(join(path, 'src/lib.rs'), '');
    write(join(path, 'Cargo.toml'), `[package]
name = "${name}"
version = "${version}"
edition = "2024"
[lib]
crate-type = ["rlib", "cdylib", "staticlib"]
${dependencies}`);
  }
  library(join(root, 'local'), 'oxide-native', version);
  library(join(root, 'oxide-native'), 'oxide-native', '0.0.1');
  library(app, 'mobile', '1.0.0', '[dependencies]\nui={package="oxide-native",path="../../local"}\n');
  library(other, 'other', '1.0.0', '[dependencies]\noxide-native={path="../../oxide-native"}\n');
  function install(name, version) {
    const path = join(dir, 'node_modules', name);
    mkdirSync(path, {recursive: true});
    write(join(path, 'package.json'), {name, version});
  }
  install('oxide-native', version);
  install('expo', '58.1.5');
  install('react-native', '0.88.2');
  for (const path of [app, other]) {
    write(join(path, 'package.json'), {private: true});
    write(join(path, 'app.json'), {expo: {plugins: [['oxide-native', {}]]}});
  }
  const prepare = () => execFileSync('cargo', ['generate-lockfile', '--offline', '--quiet'], {cwd: dir});
  return {root, dir, app, other, install, write, lock, prepare};
}

test('ビルドしたアプリでnpmとRustの版が違うときだけ、初回に対処方法を案内する', t => {
  const {app, other, install, prepare, lock} = workspace(t);
  prepare();
  const before = readFileSync(lock);
  const run = cwd => {
    const result = spawnSync(process.execPath, ['-e', `
      const {buildLibrary} = require(${JSON.stringify(require.resolve('../scripts/cargo'))});
      for (let i = 0; i < 2; i++) {
        const output = buildLibrary('wasm32-unknown-unknown', 'cdylib', new Set());
        if (!require('node:fs').existsSync(output)) process.exit(2);
      }
    `], {cwd, encoding: 'utf8', env: {...process.env, CARGO_NET_OFFLINE: 'true'}});
    assert.equal(result.status, 0, result.stderr);
    return result.stderr;
  };
  assert.doesNotMatch(run(app), /differs from npm/);
  const warning = run(other);
  assert.ok(warning.includes('Rust oxide-native 0.0.1 differs from npm ' + version), warning);
  assert.equal(warning.match(/npx oxide-native doctor/g)?.length, 1);
  install('oxide-native', '0.0.1');
  assert.doesNotMatch(run(other), /differs from npm/);
  assert.ok(run(app).includes('Rust oxide-native ' + version + ' differs from npm 0.0.1'));
  assert.deepEqual(readFileSync(lock), before);
});

test('新しいAPIを古いRustでビルドしたときはコンパイルエラーと版違いを両方表示する', t => {
  const {other, prepare, write} = workspace(t);
  prepare();
  write(join(other, 'src/lib.rs'), 'pub fn render() { oxide_native::new_input(); }');
  const result = spawnSync(process.execPath, [require.resolve('../scripts/cli'), 'build'], {
    cwd: other, encoding: 'utf8', env: {...process.env, CARGO_NET_OFFLINE: 'true'},
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /new_input/);
  assert.ok(result.stderr.includes('Rust oxide-native 0.0.1 differs from npm ' + version));
  assert.match(result.stderr, /npx oxide-native doctor/);
  assert.doesNotMatch(result.stderr, /watchInputs:|\n    at /);
  assert.equal(existsSync(join(other, 'generated/app.mjs')), false);
});

test('アプリが別名で参照したクレートとnpmの版を照合し、別のメンバーの版は混ぜない', t => {
  const {dir, app, other, lock, prepare} = workspace(t);
  prepare();
  const before = readFileSync(lock);
  const result = doctor(app);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes('Rust oxide-native ' + version));
  assert.match(result.stdout, /OK +Expo plugin/);
  assert.match(result.stdout, /OK +Rust target wasm32-unknown-unknown/);
  const mismatch = doctor(other);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /Rust oxide-native 0\.0\.1 differs/);
  assert.ok(mismatch.stderr.includes('cargo add oxide-native@=' + version));
  assert.deepEqual(readFileSync(lock), before);
  assert.equal(existsSync(join(dir, 'target')), false);
  assert.match(doctor(dir).stderr, /app crate directory/);
});

test('動的なExpo設定は実行せず、プラグインの確認を促す', t => {
  const {app, write, prepare} = workspace(t);
  prepare();
  write(join(app, 'app.config.ts'), "require('node:fs').writeFileSync('executed', '1')");
  const result = doctor(app);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /WARN.*app.config.ts.*expo.plugins/);
  assert.equal(existsSync(join(app, 'executed')), false);
});

test('開発時だけ使う依存先やWebAssemblyで有効にならない依存先をアプリ用と判定しない', t => {
  const {app, write, prepare} = workspace(t);
  const manifest = join(app, 'Cargo.toml');
  const source = readFileSync(manifest, 'utf8');
  for (const group of ['dev-dependencies', 'target."cfg(unix)".dependencies']) {
    write(manifest, source.replace('[dependencies]', '[' + group + ']'));
    prepare();
    const result = doctor(app);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /cargo add oxide-native@=/);
    assert.doesNotMatch(result.stdout, /OK +Rust oxide-native/);
  }
});

test('実行中のCLIとアプリが読み込むnpmパッケージの版違いも表示する', t => {
  const {app, prepare, install} = workspace(t);
  prepare();
  install('oxide-native', '0.0.1');
  const result = doctor(app);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /npm oxide-native 0\.0\.1/);
  assert.ok(result.stderr.includes('Rust oxide-native ' + version + ' differs from npm 0.0.1'));
});

test('ロックファイルを作成・変更せず、未解決の依存先を案内する', t => {
  const {app, lock, prepare, write} = workspace(t);
  const missing = doctor(app);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cargo fetch/);
  assert.equal(existsSync(lock), false);
  prepare();
  const before = readFileSync(lock);
  const manifest = join(app, 'Cargo.toml');
  write(manifest, readFileSync(manifest, 'utf8').replace('1.0.0', '1.0.1'));
  const stale = doctor(app);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /cargo fetch/);
  assert.deepEqual(readFileSync(lock), before);
});

test('ExpoとReact Nativeの非対応版、プラグイン漏れ、未導入のRustターゲットを一度に案内する', t => {
  const {root, app, install, write, prepare} = workspace(t);
  prepare();
  install('expo', '57.0.2');
  install('react-native', '0.89.0');
  write(join(app, 'app.json'), {expo: {plugins: ['expo-camera']}});
  // rustcが返すディレクトリだけが残っている場合も標準ライブラリを確認する。
  writeFileSync(join(root, 'rustc'), '#!/bin/sh\necho "$PWD"\n', {mode: 0o755});
  const result = doctor(app, {PATH: root + ':' + process.env.PATH});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /expo 57\.0\.2/);
  assert.match(result.stderr, /react-native 0\.89\.0/);
  assert.match(result.stderr, /expo.plugins/);
  assert.match(result.stderr, /rustup target add wasm32-unknown-unknown/);
});

test('導入前の空のディレクトリでも不足をまとめて案内し、未対応の引数は受け付けない', t => {
  const {root} = workspace(t);
  const result = doctor(root, {PATH: root});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package.json/);
  assert.match(result.stderr, /npm install/);
  assert.match(result.stderr, /Cargo.toml/);
  assert.match(result.stderr, /rustc/);
  assert.match(doctor(root, {}, '--fix').stderr, /Usage: oxide-native/);
});

function rustEnvironment(root, missing = '') {
  const rustc = execFileSync('rustup', ['which', 'rustc'], {encoding: 'utf8'}).trim();
  // 標準ライブラリの有無だけを置き換え、依存先の判定はCargoとrustcで行う。
  writeFileSync(join(root, 'libstd-test.rlib'), '');
  writeFileSync(join(root, 'rustc'), [
    '#!/bin/sh',
    'if [ "$2" = target-libdir ]; then',
    '  if [ "$4" = "$MISSING_TARGET" ]; then echo "$PWD"; else dirname "$0"; fi',
    'else',
    '  exec "$RUSTC" "$@"',
    'fi',
  ].join('\n'), {mode: 0o755});
  return {RUSTC: rustc, PATH: root + ':' + process.env.PATH, MISSING_TARGET: missing};
}

test('Androidは両方のCPUで有効な依存先を照合し、WebAssemblyだけで使える設定を検出する', t => {
  const {root, app, lock, prepare, write} = workspace(t);
  const manifest = join(app, 'Cargo.toml');
  const source = readFileSync(manifest, 'utf8');
  write(manifest, source.replace('[dependencies]', '[target.wasm32-unknown-unknown.dependencies]'));
  prepare();
  const before = readFileSync(lock);
  const env = rustEnvironment(root);
  const normal = doctor(app, env);
  assert.equal(normal.status, 0, normal.stderr);
  assert.doesNotMatch(normal.stdout, /linux-android/);
  const result = doctor(app, env, '--platform', 'android');
  assert.equal(result.status, 1);
  for (const target of ['aarch64-linux-android', 'x86_64-linux-android']) {
    assert.ok(result.stderr.includes('does not use oxide-native for ' + target), result.stderr);
  }
  assert.deepEqual(readFileSync(lock), before);
  write(manifest, source);
  prepare();
  const fixed = doctor(app, env, '--platform', 'android');
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.equal(fixed.stdout.match(/OK +Rust oxide-native /g).length, 3);
});

test('iOSは実機とシミュレーターの準備と版違いを個別に判定する', t => {
  const {root, app, lock, prepare, write} = workspace(t);
  const {targetsFor} = require('../scripts/doctor');
  const arm = ['wasm32-unknown-unknown', 'aarch64-apple-ios'];
  assert.deepEqual(targetsFor('ios', 'arm64'), [...arm, 'aarch64-apple-ios-sim']);
  assert.deepEqual(targetsFor('ios', 'x64'), [...arm, 'x86_64-apple-ios']);
  const simulator = targetsFor('ios').at(-1);
  const manifest = join(app, 'Cargo.toml');
  const source = readFileSync(manifest, 'utf8');
  write(manifest, source.replace('[dependencies]', '[target.\'cfg(not(target_os = "ios"))\'.dependencies]') +
    '[target.aarch64-apple-ios.dependencies]\ndevice={package="oxide-native",path="../../oxide-native"}\n' +
    '[target.' + simulator + '.dependencies]\nui={package="oxide-native",path="../../local"}\n');
  prepare();
  const before = readFileSync(lock);
  const result = doctor(app, rustEnvironment(root, simulator), '--platform', 'ios');
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes('rustup target add ' + simulator), result.stderr);
  assert.match(result.stderr, /Rust oxide-native 0\.0\.1 differs .* for aarch64-apple-ios/);
  assert.ok(result.stdout.includes('Rust oxide-native ' + version + ' for ' + simulator));
  assert.doesNotMatch(result.stderr, /linux-android|rustup target add aarch64-apple-ios\./);
  assert.deepEqual(readFileSync(lock), before);
});

test('対象OSを指定する診断のヘルプと引数の検証', t => {
  const {root} = workspace(t);
  const help = doctor(root, {}, '--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--platform android/);
  assert.match(help.stdout, /--platform ios/);
  for (const args of [[], ['web'], ['android', 'ios']]) {
    const result = doctor(root, {}, '--platform', ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage: oxide-native/);
    assert.doesNotMatch(result.stderr, /Cargo.toml/);
  }
});
