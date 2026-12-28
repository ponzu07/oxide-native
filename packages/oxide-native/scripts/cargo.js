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
  const missingInputs = [];
  let output;
  for (const line of result.stdout.split('\n')) {
    if (!line) continue;
    const entry = JSON.parse(line);
    if (entry.reason === 'compiler-message') {
      const {rendered, level, spans, message} = entry.message;
      if (rendered) process.stderr.write(rendered);
      // 初めて埋め込むファイルが存在しない場合、Cargoの依存一覧にはまだ載らない。
      if (level === 'error' && spans.some(s => s.is_primary &&
          ['include!', 'include_str!', 'include_bytes!'].includes(s.expansion?.macro_decl_name))) {
        const file = message.match(/`(.+)`/)?.[1];
        if (file) missingInputs.push(file);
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
    throw Object.assign(new Error(`Cargo failed to build ${manifest}`), {missingInputs});
  }
  if (!output) throw new Error(`Cargo did not produce a ${crateType} for ${manifest}`);
  return output;
};
