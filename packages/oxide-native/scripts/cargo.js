'use strict';

const {spawnSync} = require('node:child_process');
const {realpathSync} = require('node:fs');

exports.buildLibrary = function buildLibrary(target, crateType, localSources) {
  const manifest = realpathSync('Cargo.toml');
  const result = spawnSync('cargo', [
    'rustc', '--release', '--lib', '--crate-type', crateType,
    '--target', target, localSources ? '--message-format=json' : '--message-format=json-render-diagnostics',
  ], {encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});
  if (result.error) throw result.error;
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
    if (localSources && entry.package_id.startsWith('path+')) {
      localSources.add(entry.manifest_path);
      localSources.add(entry.target.src_path);
    }
    if (entry.manifest_path === manifest && entry.target.crate_types.includes(crateType)) {
      output = entry.filenames.find(file => file.endsWith(crateType === 'staticlib' ? '.a' : '.wasm'));
    }
  }
  if (result.status !== 0) {
    throw Object.assign(new Error(`Cargo failed to build ${manifest}`), {watchInputs});
  }
  if (!output) throw new Error(`Cargo did not produce a ${crateType} for ${manifest}`);
  return output;
};
