import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('retry-expo.mjs', import.meta.url));
const open = 't = 1.06s Open host.exp.Exponent with URL exp://127.0.0.1:8081?__expo_disable_fab=1';
const wait = 't = 12.58s Waiting 120.0s for Any (First Match) to exist';
const check = 't = 24.58s Checking existence of `Any (First Match)`';
const error = 'SmokeTests.swift:25: error: -[SmokeTests.SmokeTests testExample] : ';
const query = error + 'Failed to get matching snapshots: Timed out while evaluating UI query.';
const launch = error + 'Failed to launch host.exp.Exponent: Timed out while opening an application with a url.';

function verify(status, ...lines) {
  const run = spawnSync(process.execPath, [script], {encoding: 'utf8', input: lines.join('\n')});
  assert.equal(run.stderr, '');
  assert.equal(run.status, status, lines.join('\n'));
}

test('Expo Goの起動中か最初の画面を探す間にXCTestが応答しなければ再実行する', () => {
  verify(0, open, launch);
  verify(0, open, 't = 1.06s Launch host.exp.Exponent', wait, check, check, query);
});

test('画面操作後の失敗、別のエラー、再起動後の失敗は再実行しない', () => {
  verify(1, open, wait, 't = 22.21s Tap Button', query);
  verify(1, open, wait, 't=25.01s Type Bookshop', query);
  verify(1, open, 't = 22.21s Tap Button', launch);
  verify(1, open, wait, wait, query);
  verify(1, open, wait, 't = 23.11s Waiting 15.0s for Any (First Match) to exist', query);
  verify(1, open, wait, check, error + 'Missing Bookshop');
  verify(1, open, wait, query, 'error: Unexpected exit');
  verify(1, open, wait, open, launch);
  verify(1, open, wait, open, wait, query);
  verify(1, wait, query);
  verify(1, open, query);
  verify(1, open, wait, check);
});
