import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

const warning = 'warning: Scanning for Expo modules failed: `ExpoModulesMacros scan-modules` timed out after 5000 ms.';
const missing = "error: Scanning for @ExpoModule classes didn't complete (see the warnings above), so the module classes of these packages are missing from the modules provider: expo-modules-core.";
const timeout = warning + '\n' + missing;
const compile = 'Card.swift:12:3: error: unknown type';

function run(t, first, second = '', smoke = 0, buildFailure = 65) {
  const root = mkdtempSync(join(tmpdir(), 'oxide ios '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const script = join(root, 'scripts/test-ios.sh');
  mkdirSync(join(root, 'scripts/ios'), {recursive: true});
  copyFileSync(new URL('../test-ios.sh', import.meta.url), script);
  mkdirSync(join(root, 'examples/counter/ios'), {recursive: true});
  writeFileSync(join(root, 'examples/counter/app.json'), '{"expo":{"ios":{"bundleIdentifier":"test"}}}');
  function stub(name, body) {
    writeFileSync(join(root, name), '#!/bin/bash\nset -eu\n' + body, {mode: 0o755});
  }
  stub('xcrun', `
    case "$*" in
      *--show-sdk-version) echo 26.5 ;;
      "simctl list "*) echo '{"devices":{"com.apple.iOS-26-5":[{"name":"iPhone","udid":"phone"}]}}' ;;
    esac
  `);
  stub('npx', 'echo prebuild');
  stub('pod', 'echo pods');
  stub('xcodebuild', `
    [[ $1 != -version ]] || exit 0
    result=$FIRST
    if [[ -f calls ]]; then result=$SECOND; fi
    echo "$*" >>calls
    if [[ -n "$result" ]]; then echo "$result" >&2; exit "$BUILD_FAILURE"; fi
  `);
  stub('scripts/ios/smoke.sh', 'echo smoke; exit "$SMOKE"');
  const result = spawnSync('bash', [script, 'counter', 'release'], {
    env: {...process.env, PATH: root + ':' + process.env.PATH, FIRST: first, SECOND: second,
      SMOKE: String(smoke), BUILD_FAILURE: String(buildFailure)},
    encoding: 'utf8',
  });
  const calls = readFileSync(join(root, 'examples/counter/calls'), 'utf8').trim().split('\n');
  assert.equal(new Set(calls).size, 1);
  assert.match(calls[0], /-configuration Release/);
  for (const step of ['prebuild', 'pods']) assert.equal(result.stdout.split('\n').filter(s => s === step).length, 1);
  return {...result, attempts: calls.length, log: name => readFileSync(join(root, 'target/ios/counter', name), 'utf8')};
}

test('Expoのモジュール検出が時間切れのときだけ同じビルドをやり直す', t => {
  const retry = run(t, timeout);
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(retry.attempts, 2);
  assert.equal(retry.log('scan-timeout.log'), timeout + '\n');
  assert.equal(retry.stdout.split('\n').filter(s => s === 'smoke').length, 1);
});

test('コンパイルエラーや検出失敗の原因が不明な場合は再試行しない', t => {
  for (const first of [compile, warning, missing, timeout + '\n' + compile, 'error[E0001]: failed\n' + timeout]) {
    const result = run(t, first);
    assert.notEqual(result.status, 0);
    assert.equal(result.attempts, 1);
    assert.doesNotMatch(result.stdout, /smoke/);
  }
});

test('ビルド中断時は時間切れのログが残っていても再試行しない', t => {
  const result = run(t, timeout, '', 0, 143);
  assert.notEqual(result.status, 0);
  assert.equal(result.attempts, 1);
  assert.doesNotMatch(result.stdout, /smoke/);
});

test('再ビルドも失敗したら両方の記録を残して終了する', t => {
  for (const second of [timeout, compile]) {
    const result = run(t, timeout, second);
    assert.notEqual(result.status, 0);
    assert.equal(result.attempts, 2);
    assert.equal(result.log('scan-timeout.log'), timeout + '\n');
    assert.equal(result.log('build.log'), second + '\n');
    assert.doesNotMatch(result.stdout, /smoke/);
  }
});

test('iPhoneの操作試験の失敗はやり直さずに返す', t => {
  const result = run(t, '', '', 7);
  assert.equal(result.status, 7);
  assert.equal(result.attempts, 1);
  assert.equal(result.stdout.split('\n').filter(s => s === 'smoke').length, 1);
});
