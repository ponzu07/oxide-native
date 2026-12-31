'use strict';

const {spawnSync} = require('node:child_process');
const {mkdtempSync, readFileSync, realpathSync, rmSync, statSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {compiledInputs} = require('./watch');

let lastWarning;

function warnIfMismatched(versions) {
  // ビルドの出力だけでは複数の版のうちアプリが使う版を区別できない。
  if (versions.size !== 1) return;
  const [rust] = versions;
  let npm;
  try {
    const path = require.resolve('oxide-native/package.json', {paths: [process.cwd()]});
    npm = JSON.parse(readFileSync(path, 'utf8')).version;
  } catch {
    return;
  }
  const warning = npm && npm !== rust
    ? `Rust oxide-native ${rust} differs from npm ${npm}. Use matching versions and run npx oxide-native doctor.`
    : undefined;
  if (warning && warning !== lastWarning) console.warn('Warning:', warning);
  lastWarning = warning;
}

function compile(target, crateType, localSources, cache, reused) {
  const manifest = realpathSync('Cargo.toml');
  const result = spawnSync('cargo', [
    'rustc', '--release', '--lib', '--crate-type', crateType,
    '--target', target, ...(cache ? ['--target-dir', cache] : []),
    localSources ? '--message-format=json' : '--message-format=json-render-diagnostics',
  ], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
    env: cache ? {...process.env, CARGO_TARGET_DIR: cache, CARGO_BUILD_BUILD_DIR: cache} : process.env,
  });
  if (result.error) throw result.error;
  const versions = new Set();
  const watchInputs = new Set();
  let output;
  for (const line of result.stdout.split('\n')) {
    if (!line) continue;
    const entry = JSON.parse(line);
    if (entry.reason === 'compiler-message') {
      const {rendered, level, spans, message} = entry.message;
      if (rendered) process.stderr.write(rendered);
      // 失敗したビルドでは、src外のモジュールや埋め込み先が依存一覧に載らない。
      if (level === 'error' && entry.package_id.startsWith('path+')) {
        for (const span of spans) {
          if (!span.is_primary || span.file_name.startsWith('<')) continue;
          watchInputs.add(span.file_name);
          if (['include!', 'include_str!', 'include_bytes!'].includes(span.expansion?.macro_decl_name)) {
            const file = message.match(/`(.+)`/)?.[1];
            if (file) watchInputs.add(file);
          }
        }
      }
      continue;
    }
    if (entry.reason !== 'compiler-artifact') continue;
    if (entry.target.name === 'oxide_native' && entry.manifest_path !== manifest) {
      // Cargoはパスの末尾とクレート名が同じなら名前を省略する。
      const match = entry.package_id.match(/(?:\/oxide-native#|#oxide-native@)(\d+\.\d+\.\d+[\w.+-]*)$/);
      if (match) versions.add(match[1]);
    }
    if (entry.package_id.startsWith('path+')) {
      localSources?.add(entry.manifest_path);
      localSources?.add(entry.target.src_path);
      if (reused && entry.fresh) {
        for (const file of entry.filenames) {
          if (/\.(rlib|wasm|a)$/.test(file)) reused.push(file);
        }
      }
    }
    if (entry.manifest_path === manifest && entry.target.crate_types.includes(crateType)) {
      output = entry.filenames.find(file => file.endsWith(crateType === 'staticlib' ? '.a' : '.wasm'));
    }
  }
  warnIfMismatched(versions);
  if (result.status !== 0) {
    throw Object.assign(new Error(`Cargo failed to build ${manifest}`), {watchInputs});
  }
  if (!output) throw new Error(`Cargo did not produce a ${crateType} for ${manifest}`);
  return output;
}

// ファイルを過去の更新日時のまま復元すると、Cargoは古い結果を再利用することがある。
function restoredInput(output, reused) {
  if (!reused.length) return false;
  // 依存先がパッケージ外から読み込むファイルもあるので、ディレクトリだけで所属を決めない。
  const times = reused.map(path => statSync(path, {bigint: true}).mtimeNs);
  for (const input of compiledInputs(output)) {
    const file = statSync(input, {bigint: true, throwIfNoEntry: false});
    if (!file || file.mtimeNs >= file.ctimeNs) continue;
    if (times.some(time => file.mtimeNs <= time && time < file.ctimeNs)) return true;
  }
  return false;
}

function createBuilder(target, crateType) {
  let cache;
  function close() {
    if (!cache) return;
    rmSync(cache, {force: true, recursive: true});
    cache = undefined;
    process.off('exit', close);
  }
  return {
    build(localSources) {
      const reused = [];
      const output = compile(target, crateType, localSources, cache, reused);
      if (!restoredInput(output, reused)) return output;
      // 元のキャッシュには手を加えず、監視中は新しい出力先を使う。
      close();
      cache = mkdtempSync(join(tmpdir(), 'oxide-native-'));
      process.once('exit', close);
      console.warn('Rust inputs may have older timestamps. Rebuilding in a temporary directory.');
      return compile(target, crateType, localSources, cache);
    },
    close,
  };
}
exports.createBuilder = createBuilder;
exports.buildLibrary = (target, type, sources) => createBuilder(target, type).build(sources);
