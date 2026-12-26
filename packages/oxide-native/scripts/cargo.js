'use strict';

const {execFileSync} = require('node:child_process');
const {realpathSync} = require('node:fs');

exports.buildLibrary = function buildLibrary(target, crateType) {
  const manifest = realpathSync('Cargo.toml');
  const logs = execFileSync('cargo', [
    'rustc', '--release', '--lib', '--crate-type', crateType,
    '--target', target, '--message-format=json-render-diagnostics',
  ], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
  const app = logs.trim().split('\n').map(JSON.parse).find((entry) =>
    entry.reason === 'compiler-artifact' &&
    entry.manifest_path === manifest &&
    entry.target.crate_types.includes(crateType));
  if (!app) throw new Error(`Cargo did not produce a ${crateType} for ${manifest}`);
  return app.filenames[0];
};
