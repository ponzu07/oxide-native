#!/usr/bin/env node
'use strict';

const {execFileSync, spawn} = require('node:child_process');
const {mkdirSync, renameSync, watch, writeFileSync} = require('node:fs');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const {buildLibrary} = require('./cargo');

const output = path.resolve('generated/app.mjs');

function build() {
  const wasm = buildLibrary('wasm32-unknown-unknown', 'cdylib');
  const js = execFileSync(process.execPath, [
    require.resolve('binaryen/bin/wasm2js'), wasm, '-O', '--all-features',
  ], {maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});
  mkdirSync(path.dirname(output), {recursive: true});
  writeFileSync(output + '.tmp', js);
  renameSync(output + '.tmp', output);
  console.log(`Rust → JS: ${js.length} bytes (${gzipSync(js).length} gzip)`);
}

function start() {
  let pending;
  const watcher = watch('src', {recursive: true}, (_, file) => {
    if (file && !file.endsWith('.rs')) return;
    clearTimeout(pending);
    pending = setTimeout(() => {
      try {
        build();
      } catch (error) {
        console.error(error.message);
      }
    }, 120);
  });
  const cli = path.join(path.dirname(require.resolve('expo/package.json')), 'bin/cli');
  const child = spawn(process.execPath, [cli, 'start', '--go', ...process.argv.slice(3)], {
    stdio: 'inherit',
  });
  child.on('exit', (code) => {
    watcher.close();
    process.exitCode = code ?? 1;
  });
}

const command = process.argv[2];
if (!['build', 'start'].includes(command)) {
  throw new Error('Usage: oxide-native build | start [Expo options]');
}
build();
if (command === 'start') start();
