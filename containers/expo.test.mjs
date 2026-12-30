import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

const linuxTest = process.platform === 'linux' ? test : test.skip;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'oxide app '));
  t.after(() => rmSync(cwd, {force: true, recursive: true}));
  const log = join(cwd, 'log');
  writeFileSync(join(cwd, 'podman'), String.raw`#!/usr/bin/env node
const args = process.argv.slice(2);
require('node:fs').appendFileSync(process.env.LOG, JSON.stringify(args) + '\n');
if (args[0] === 'image' && process.env.MISSING) process.exit(1);
if (args[0] === 'build' && process.env.FAILED) process.exit(17);
`, {mode: 0o755});
  const app = '図書館 カード';
  const path = join(cwd, app);
  function run(args, status = 0, env = {}) {
    writeFileSync(log, '');
    const result = spawnSync('bash', [join(import.meta.dirname, 'expo'), ...args], {
      cwd, encoding: 'utf8', env: {...process.env, PATH: cwd + ':' + process.env.PATH, LOG: log, ...env},
    });
    assert.equal(result.status, status, result.stderr + result.stdout);
    return readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  }
  return {run, path, app};
}

linuxTest('作成したアプリのキャッシュを再利用し、指定したアドレスにだけExpoを公開する', t => {
  const {run, path, app} = fixture(t);
  const [lookup, build, init] = run(['init', app, '--template', 'form'], 0, {MISSING: '1'});
  assert.equal(lookup[0], 'image');
  assert.equal(build[0], 'build');
  assert.ok(!build.some(arg => arg.startsWith('--cpus=')));
  assert.ok(init.includes('--cpus=2'));
  assert.ok(build.includes(lookup.at(-1)) && init.includes(lookup.at(-1)));
  assert.ok(init.includes(path + ':/work/' + app));
  assert.deepEqual(init.slice(-3), ['init', '--template', 'form']);
  const cache = init.find(arg => arg.startsWith('oxide-cargo-'));
  assert.ok(cache);
  for (const file of ['Cargo.toml', 'package.json']) writeFileSync(join(path, file), '');
  const [, install] = run(['install', app]);
  assert.ok(install.includes(cache));
  mkdirSync(join(path, 'node_modules/.bin'), {recursive: true});
  writeFileSync(join(path, 'node_modules/.bin/oxide-native'), '', {mode: 0o755});
  const [, start] = run(['start', './' + app, '192.168.1.21']);
  assert.ok(start.includes(cache));
  assert.equal(start[start.indexOf('-p') + 1], '192.168.1.21:8081:8081');
  assert.ok(start.includes('EXPO_PACKAGER_PROXY_URL=http://192.168.1.21:8081'));
  const [, check] = run(['test', app]);
  assert.ok(check.includes('--network=none') && !check.includes('-p'));
  const missing = run(['test', app], 1, {MISSING: '1'});
  assert.deepEqual(missing.map(call => call[0]), ['image']);
  const [, other] = run(['init', '別のアプリ']);
  assert.ok(!other.includes(cache));
});

linuxTest('作成先にファイルがある場合と無効な引数ではPodmanを起動しない', t => {
  const {run, path, app} = fixture(t);
  mkdirSync(path);
  const file = join(path, '.gitignore');
  writeFileSync(file, 'keep');
  assert.deepEqual(run(['init', app], 1), []);
  assert.equal(readFileSync(file, 'utf8'), 'keep');
  for (const ip of ['0.0.0.0', '256.1.2.3', '10.0.0.02', '1.2', '127.0.0.1:80']) {
    assert.deepEqual(run(['start', app, ip], 2), []);
  }
  assert.deepEqual(run(['init', 'new', '--template', 'other'], 2), []);
});

linuxTest('イメージを作成できないときは空のフォルダーも残さず終了する', t => {
  const {run, path, app} = fixture(t);
  const calls = run(['init', app], 17, {MISSING: '1', FAILED: '1'});
  assert.deepEqual(calls.map(call => call[0]), ['image', 'build']);
  assert.ok(!existsSync(path));
});
