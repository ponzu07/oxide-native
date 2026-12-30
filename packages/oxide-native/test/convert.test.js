'use strict';

const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const os = require('node:os');
const {join} = require('node:path');
const {test} = require('node:test');
const {createWriter} = require('../scripts/convert');

for (const [cores, supported] of [[1, true], [1, false], [2, true]]) {
  test(`${cores}CPUでの再変換でNode.jsの対応状況に応じて設定を選ぶ(対応${supported ? 'あり' : 'なし'})`, t => {
    t.mock.method(os, 'availableParallelism', () => cores);
    const dir = mkdtempSync(join(os.tmpdir(), 'oxide build '));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const wasm = join(dir, 'app.wasm');
    const output = join(dir, 'app.mjs');
    const write = createWriter(output);
    const probe = t.mock.method(childProcess, 'spawnSync', (cmd, args) => {
      assert.equal(cmd, process.execPath);
      assert.deepEqual(args, ['--liftoff-only', '-e', '']);
      return {status: supported ? 0 : 9};
    });
    const convert = t.mock.method(childProcess, 'execFileSync', (cmd, args) => {
      assert.equal(cmd, process.execPath);
      const bytes = readFileSync(wasm);
      assert.deepEqual(args, [
        ...(cores === 1 && supported && bytes.length <= 128 * 1024 ? ['--liftoff-only'] : []),
        require.resolve('binaryen/bin/wasm2js'), wasm, '-O', '--all-features',
      ]);
      return bytes;
    });
    for (const size of [128 * 1024 + 1, 128 * 1024, 4096, 4096, 256 * 1024]) {
      writeFileSync(wasm, Buffer.alloc(size));
      write(wasm);
      assert.equal(readFileSync(output).length, size);
      if (convert.mock.callCount() === 1) assert.equal(probe.mock.callCount(), 0);
    }
    assert.equal(probe.mock.callCount(), cores === 1 ? 1 : 0);
    assert.equal(convert.mock.callCount(), 4);
  });
}
