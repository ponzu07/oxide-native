import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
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
  writeFileSync(join(path, 'node_modules/.bin/oxide-native'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', {mode: 0o755});
  function forwarded(args) {
    const result = spawnSync('sh', args.slice(args.indexOf('sh') + 1), {cwd: path, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n');
  }
  const [, start] = run(['start', './' + app, '192.168.1.21']);
  assert.ok(start.includes(cache));
  assert.equal(start[start.indexOf('-p') + 1], '192.168.1.21:8081:8081');
  assert.ok(start.includes('EXPO_PACKAGER_PROXY_URL=http://192.168.1.21:8081'));
  const [, otherPort] = run(['start', app, '127.0.0.1', '--port', '18083']);
  assert.equal(otherPort[otherPort.indexOf('-p') + 1], '127.0.0.1:18083:18083');
  assert.ok(otherPort.includes('EXPO_PACKAGER_PROXY_URL=http://127.0.0.1:18083'));
  assert.deepEqual(forwarded(start), ['start', '--max-workers', '1']);
  assert.deepEqual(forwarded(otherPort), ['start', '--max-workers', '1', '--port', '18083']);
  const [, check] = run(['test', app]);
  assert.ok(check.includes('--network=none') && !check.includes('-p'));
  const missing = run(['test', app], 1, {MISSING: '1'});
  assert.deepEqual(missing.map(call => call[0]), ['image']);
  const [, other] = run(['init', '別のアプリ', '--template', 'notes']);
  assert.deepEqual(other.slice(-3), ['init', '--template', 'notes']);
  assert.ok(!other.includes(cache));
});

linuxTest('設定の確認では通信とアプリへの書き込みを止め、診断結果を返す', t => {
  const {run, path, app} = fixture(t);
  assert.deepEqual(run(['doctor', app], 1), []);
  mkdirSync(join(path, 'node_modules/.bin'), {recursive: true});
  for (const name of ['Cargo.toml', 'package.json']) writeFileSync(join(path, name), '');
  assert.deepEqual(run(['doctor', app], 1), []);
  writeFileSync(join(path, 'node_modules/.bin/oxide-native'), '#!/bin/sh\nprintf "%s\\n" "$@"\nexit 7\n', {mode: 0o755});
  assert.deepEqual(run(['doctor', app, '--unknown'], 2), []);
  const missing = run(['doctor', app], 1, {MISSING: '1'});
  assert.deepEqual(missing.map(call => call[0]), ['image']);
  const [, install] = run(['install', app]);
  const [image, check] = run(['doctor', app]);
  assert.deepEqual([image[0], check[0]], ['image', 'run']);
  assert.ok(check.includes('--network=none') && !check.includes('-p'));
  assert.ok(check.includes(path + ':/work/' + app + ':ro'));
  assert.ok(!check.includes(path + ':/work/' + app));
  assert.ok(check.includes(install.find(arg => arg.startsWith('oxide-cargo-'))));
  const result = spawnSync('sh', check.slice(check.indexOf('sh') + 1), {cwd: path, encoding: 'utf8'});
  assert.equal(result.status, 7, result.stderr);
  assert.equal(result.stdout, 'doctor\n');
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
  for (const args of [
    ['--port'], ['8082'], ['--port', ''], ['--port', '0'], ['--port', '-1'],
    ['--port', '08082'], ['--port', '65536'], ['--port', '8081:8082'],
    ['--port', '8082', '--port', '8083'], ['--other', '8082'],
  ]) {
    assert.deepEqual(run(['start', app, '127.0.0.1', ...args], 2), []);
  }
  assert.deepEqual(run(['init', 'new', '--template', 'other'], 2), []);
});

linuxTest('イメージを作成できないときは空のフォルダーも残さず終了する', t => {
  const {run, path, app} = fixture(t);
  const calls = run(['init', app], 17, {MISSING: '1', FAILED: '1'});
  assert.deepEqual(calls.map(call => call[0]), ['image', 'build']);
  assert.ok(!existsSync(path));
});

linuxTest('作成時に識別子とひな形を渡し、指定が不正なら起動しない', t => {
  const {run, app} = fixture(t);
  for (const options of [
    ['--app-id', 'jp.example.work1'],
    ['--app-id', 'jp.example.work1', '--template', 'notes'],
    ['--template', 'todo', '--app-id', 'jp.example.tasks'],
    ['--template', 'form', '--app-id', 'jp.example.work1'],
  ]) {
    const [, init] = run(['init', app, ...options]);
    assert.deepEqual(init.slice(-options.length - 1), ['init', ...options]);
  }
  for (const options of [
    ['--app-id'], ['--app-id', 'jp.2wrong'], ['--app-id', 'jp.some app'],
    ['--template', 'notes', '--template', 'form'], ['--app-id', 'org.a', '--app-id', 'org.b'],
    ['--app-id', 'jp.app', '--other', 'notes'],
  ]) assert.deepEqual(run(['init', app, ...options], 2), []);
});

linuxTest('識別子が長すぎる場合は出力先を作らず、Podmanを起動しない', t => {
  const {run, path, app} = fixture(t);
  const id = 'jp.example.'.padEnd(223, 'a');
  assert.deepEqual(run(['init', app, '--app-id', id + 'a'], 1), []);
  assert.equal(existsSync(path), false);
  const [, init] = run(['init', app, '--app-id', id]);
  assert.deepEqual(init.slice(-2), ['--app-id', id]);
});

linuxTest('表示名を1つの引数で渡し、不正な場合はコンテナを起動しない', t => {
  const {run, app} = fixture(t);
  const options = ['--template', 'notes', '--name', '図書館 / メモ📚', '--app-id', 'jp.example.library'];
  const [, init] = run(['init', app, ...options]);
  assert.deepEqual(init.slice(-options.length - 1), ['init', ...options]);
  for (const args of [[], [''], ['  '], ['A\nB'], ['a', '--name', 'b'], ['--template', 'form']]) {
    assert.deepEqual(run(['init', app, '--name', ...args], 2), []);
  }
});

linuxTest('指定したアイコンだけを読み取り専用で渡し、ほかの引数を保つ', t => {
  const {run, app, path} = fixture(t);
  const file = '本の 表紙 📚.png';
  const icon = join(path, '..', file);
  writeFileSync(icon, 'image');
  for (const args of [[], [''], [file, '--icon', file], ['--template', 'todo']]) {
    assert.deepEqual(run(['init', app, '--icon', ...args], 2), []);
  }
  for (const source of ['missing', '.']) assert.deepEqual(run(['init', app, '--icon', source], 1), []);
  const alias = join(path, '..', 'link');
  for (const special of [icon + '\n', icon + ':ro']) writeFileSync(special, 'other');
  symlinkSync(icon + '\n', alias);
  assert.deepEqual(run(['init', app, '--icon', alias], 2), []);
  assert.deepEqual(run(['init', app, '--icon', file + ':ro'], 2), []);
  const [, init] = run(['init', app, '--name', '読書', '--icon', file, '--template', 'todo']);
  assert.ok(init.includes(icon + ':/opt/oxide-icon.png:ro'));
  assert.deepEqual(init.slice(-7), ['init', '--name', '読書', '--icon', '/opt/oxide-icon.png', '--template', 'todo']);
});
