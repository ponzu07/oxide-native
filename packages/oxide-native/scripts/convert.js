'use strict';

const childProcess = require('node:child_process');
const {lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync} = require('node:fs');
const os = require('node:os');
const {dirname} = require('node:path');

function converter() {
  const single = os.availableParallelism?.() === 1;
  let baseline;
  return (wasm, bytes) => {
    const args = [require.resolve('binaryen/bin/wasm2js'), wasm, '-O', '--all-features'];
    // 1CPUでは変換器の最適化が処理を待たせるため、小さなアプリでだけ省く。
    if (single && bytes <= 128 * 1024) {
      baseline ??= childProcess.spawnSync(process.execPath, ['--liftoff-only', '-e', ''],
        {stdio: 'ignore'}).status === 0;
      if (baseline) args.unshift('--liftoff-only');
    }
    return childProcess.execFileSync(process.execPath, args,
      {maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});
  };
}

function matches(output, js) {
  try {
    const file = lstatSync(output);
    return file.isFile() && file.size === js.length && js.equals(readFileSync(output));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

// 保存と取り消しで同じ成果物に戻ったときは再変換しない。保持するのは直近2件、合計8MiBまで。
exports.createWriter = function createWriter(output, transform = converter()) {
  const recent = [];
  return function write(wasm) {
    const input = readFileSync(wasm);
    const at = recent.findIndex(entry => entry.input.equals(input));
    const js = at < 0 ? transform(wasm, input.length) : recent.splice(at, 1)[0].js;
    // 別のビルドが変換中にファイルを差し替えた場合は結果を記憶しない。
    if (input.length + js.length <= 4 * 1024 * 1024 && (at >= 0 || input.equals(readFileSync(wasm)))) {
      recent.unshift({input, js});
      if (recent.length > 2) recent.pop();
    }

    // 実際の出力を確認し、削除や手動編集からは復旧する。
    if (matches(output, js)) return;
    mkdirSync(dirname(output), {recursive: true});
    const temporary = output + '.' + process.pid + '.tmp';
    writeFileSync(temporary, js);
    renameSync(temporary, output);
    return js;
  };
};
