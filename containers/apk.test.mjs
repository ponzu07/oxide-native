import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

const linux = process.platform === 'linux' ? test : test.skip;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'oxide apk '));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const app = join(cwd, '入力 見本');
  const dest = join(cwd, '試用 1.apk');
  const log = join(cwd, 'calls');
  mkdirSync(join(app, 'src'), {recursive: true});
  for (const name of ['Cargo.toml', 'Cargo.lock', 'src/lib.rs', 'package.json', 'package-lock.json', 'app.json']) {
    writeFileSync(join(app, name), '');
  }
  writeFileSync(join(cwd, 'podman'), String.raw`#!/usr/bin/env node
const {appendFileSync, writeFileSync} = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.LOG, JSON.stringify(args) + '\n');
if (args[0] === 'image' && process.env.MISSING) process.exit(1);
if (args[0] === 'run') {
  const output = args.find(arg => arg.endsWith(':/output.apk')).split(':')[0];
  writeFileSync(output, 'APK');
  if (process.env.LATE) writeFileSync(process.env.LATE, 'keep');
  if (process.env.STOP_BUILD) {
    const command = require('node:fs').readFileSync('/proc/' + process.ppid + '/cmdline', 'utf8');
    if (command.split('\0')[1] !== process.env.APK_SCRIPT) throw new Error('Expected the APK script to be running');
    process.once('SIGTERM', () => process.exit(0));
    process.kill(process.ppid, process.env.STOP_BUILD);
    setTimeout(() => appendFileSync(process.env.LOG, '["still running"]\n'), 2000);
  }
  if (process.env.INCOMPLETE) process.exit(17);
}
`, {mode: 0o755});
  const run = (status, extra = [], env = {}) => {
    writeFileSync(log, '');
    const result = spawnSync('bash', [join(import.meta.dirname, 'apk'), app, dest, ...extra], {
      cwd, encoding: 'utf8', env: {...process.env, PATH: cwd + ':' + process.env.PATH, LOG: log, ...env},
    });
    assert.equal(result.status, status, result.stderr + result.stdout);
    assert.ok(!readdirSync(cwd).some(name => name.startsWith('.oxide-apk.')));
    return readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  };
  return {app, dest, run};
}

function checkCacheLock(args) {
  assert.ok(args.includes('oxide-native-gradle:/root/.gradle'));
  const shell = args.indexOf('bash');
  assert.deepEqual(args.slice(shell - 3, shell), ['flock', '--no-fork', '/root/.gradle/oxide-apk.lock']);
}

linux('試用APKの出力時に元のアプリを読み取り専用で扱い、端末を接続しない', t => {
  const {app, dest, run} = fixture(t);
  const [lookup, build, args] = run(0, [], {MISSING: '1'});
  assert.equal(lookup[0], 'image');
  assert.equal(build[0], 'build');
  assert.match(lookup.at(-1), /^localhost\/oxide-native-dev:[0-9a-f]{16}$/);
  assert.equal(build[build.indexOf('-t') + 1], lookup.at(-1));
  assert.ok(args.includes(lookup.at(-1)));
  checkCacheLock(args);
  assert.ok(args.includes(app + ':/source:ro'));
  assert.match(args.at(-1), /-PreactNativeDevServerIp=localhost\s/);
  assert.ok(!args.some(arg => arg.startsWith('--device') || arg === '-p'));
  assert.equal(readFileSync(dest, 'utf8'), 'APK');
  assert.deepEqual(run(1), []);
});

linux('オフラインではダウンロードせず、途中で失敗したAPKを残さない', t => {
  const {dest, run} = fixture(t);
  assert.deepEqual(run(1, ['--offline'], {MISSING: '1'}).map(call => call[0]), ['image']);
  const [, args] = run(17, ['--offline'], {INCOMPLETE: '1'});
  checkCacheLock(args);
  assert.ok(args.includes('--network=none'));
  assert.ok(args.includes('npm_config_offline=true'));
  assert.ok(args.includes('CARGO_NET_OFFLINE=true'));
  assert.ok(args.includes('oxide-native-sdk:/opt/android-sdk-linux:ro'));
  assert.throws(() => readFileSync(dest), {code: 'ENOENT'});
  run(1, [], {LATE: dest});
  assert.equal(readFileSync(dest, 'utf8'), 'keep');
});

linux('Androidプロジェクトがある場合、出力がリンクの場合や引数が不正な場合は作成しない', t => {
  const {app, dest, run} = fixture(t);
  assert.deepEqual(run(2, ['--other']), []);
  symlinkSync('missing', dest);
  assert.deepEqual(run(1), []);
  rmSync(dest);
  mkdirSync(join(app, 'android'));
  assert.deepEqual(run(1), []);
});

for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  linux('中断時にビルドを停止し、APKと作業ファイルを残さない(' + signal + ')', t => {
    const {run, dest} = fixture(t);
    const calls = run(status, [], {STOP_BUILD: signal, APK_SCRIPT: join(import.meta.dirname, 'apk')});
    assert.deepEqual(calls.map(call => call[0]), ['image', 'run']);
    assert.throws(() => readFileSync(dest), {code: 'ENOENT'});
  });
}
