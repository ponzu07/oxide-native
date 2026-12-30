'use strict';

const {spawnSync} = require('node:child_process');
const {readFileSync, realpathSync} = require('node:fs');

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

exports.buildLibrary = function buildLibrary(target, crateType, localSources) {
  const manifest = realpathSync('Cargo.toml');
  const result = spawnSync('cargo', [
    'rustc', '--release', '--lib', '--crate-type', crateType,
    '--target', target, localSources ? '--message-format=json' : '--message-format=json-render-diagnostics',
  ], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});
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
    if (localSources && entry.package_id.startsWith('path+')) {
      localSources.add(entry.manifest_path);
      localSources.add(entry.target.src_path);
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
};
