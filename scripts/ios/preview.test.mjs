import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';

function run(t, testStatus, exportStatus = 0, example = 'notes') {
  const root = mkdtempSync(join(tmpdir(), 'oxide ios '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const dir = join(root, 'scripts/ios');
  mkdirSync(dir, {recursive: true});
  for (const file of ['smoke.sh', 'preview.mjs', 'SmokeTests.swift']) {
    copyFileSync(new URL(file, import.meta.url), join(dir, file));
  }
  function command(name, script) {
    writeFileSync(join(root, name), '#!/bin/bash\nset -eu\n' + script, {mode: 0o755});
  }
  command('ruby', 'cat >/dev/null');
  command('xcodebuild', `
    echo 'OXIDE_APPEARANCE dark'
    echo 'OXIDE_APPEARANCE system'
    echo 'OXIDE_APPEARANCE light' >&2
    exit ${testStatus}
  `);
  command('xcrun', `
    if [[ $1 == simctl ]]; then
      if [[ $2 == ui ]]; then
        [[ $3 == test && $4 == appearance ]]
        if [[ $# == 4 ]]; then echo 'Current system appearance: dark'
        else echo "$5" >>appearance.log
        fi
      fi
      exit 0
    fi
    [[ $1 == xcresulttool && $2 == export && $3 == attachments && $6 == --output-path ]]
    if (( ${exportStatus} )); then exit ${exportStatus}; fi
    mkdir -p "$7"
    cd "$7"
    echo '[{"attachments":[
      {"suggestedHumanReadableName":"oxide-1.png","exportedFileName":"note.png"},
      {"suggestedHumanReadableName":"Screenshot","exportedFileName":"automatic.png"}
    ]}]' >manifest.json
    echo 選択 >note.png
    echo 自動 >automatic.png
  `);
  const result = spawnSync('bash', [join(dir, 'smoke.sh'), 'test', 'example', example], {
    env: {...process.env, PATH: root + ':' + process.env.PATH, OXIDE_IOS_SCREENSHOTS: 'export'},
    encoding: 'utf8',
  });
  assert.equal(result.status, testStatus || exportStatus, result.stderr);
  const log = join(root, 'appearance.log');
  if (example === 'todo') {
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), ['light', 'dark', 'light', 'dark']);
  } else {
    assert.ok(!readdirSync(root).includes('appearance.log'));
  }
  return join(root, 'target/ios', example + '-preview');
}

test('iOSのテストが途中で失敗しても、指定した画面だけを取り出す', t => {
  const saved = run(t, 65);
  assert.deepEqual(readdirSync(saved), ['oxide-1.png']);
  assert.equal(readFileSync(join(saved, 'oxide-1.png'), 'utf8').trim(), '選択');
});

test('画面を取り出せない場合は、テストで先に発生したエラーを優先する', t => {
  run(t, 65, 7);
  run(t, 0, 7);
});

test('ToDoの配色を切り替え、試験に失敗しても元の配色に戻す', t => {
  run(t, 0, 0, 'todo');
  run(t, 65, 0, 'todo');
});
