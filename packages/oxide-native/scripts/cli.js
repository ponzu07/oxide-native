#!/usr/bin/env node
'use strict';

const {execFileSync, spawn} = require('node:child_process');
const {existsSync, mkdirSync, renameSync, writeFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const {buildLibrary} = require('./cargo');
const {watchSources} = require('./watch');

const output = path.resolve('generated/app.mjs');

function build() {
  const sources = new Set();
  const wasm = buildLibrary('wasm32-unknown-unknown', 'cdylib', sources);
  const js = execFileSync(process.execPath, [
    require.resolve('binaryen/bin/wasm2js'), wasm, '-O', '--all-features',
  ], {maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']});
  mkdirSync(path.dirname(output), {recursive: true});
  const temporary = output + '.' + process.pid + '.tmp';
  writeFileSync(temporary, js);
  renameSync(temporary, output);
  console.log(`Rust → JS: ${js.length} bytes (${gzipSync(js).length} gzip)`);
  return {sources, wasm};
}

function start() {
  const fromApp = createRequire(path.resolve('package.json'));
  const cli = path.join(path.dirname(fromApp.resolve('expo/package.json')), 'bin/cli');
  const workspace = execFileSync('cargo', ['locate-project', '--workspace', '--message-format', 'plain'],
    {encoding: 'utf8'}).trim();
  const watcher = watchSources(workspace, build, {
    failFast: !!process.env.CI && process.env.CI !== 'false',
    onReady() {
      const preload = ['--require', require.resolve('./metro-watch')];
      const child = spawn(process.execPath, [...preload, cli, 'start', '--go', ...process.argv.slice(3)], {
        stdio: 'inherit',
      });
      child.on('error', error => console.error(error.message));
      child.on('close', code => {
        watcher.close();
        process.exitCode = code ?? 1;
      });
    },
  });
}

const command = process.argv[2];
const usage = 'Usage: oxide-native build | start [Expo options] | doctor | init <directory>';
if (command === '--version' || command === '-v') {
  console.log(require('../package.json').version);
} else if (command === '--help' || command === '-h' ||
           (command === 'init' && ['--help', '-h'].includes(process.argv[3]))) {
  console.log(usage);
  console.log('  init    Create a Rust and Expo app in a new or empty directory.');
  console.log('  doctor  Check installed versions, Expo configuration and Rust targets offline.');
} else if (command === 'init' && process.argv.length === 4 && process.argv[3] && !process.argv[3].startsWith('-')) {
  try {
    require('./init').init(process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (command === 'doctor' && process.argv.length === 3) {
  process.exitCode = require('./doctor').doctor();
} else if (!['build', 'start'].includes(command)) {
  console.error(usage);
  process.exitCode = 1;
} else if (!existsSync('Cargo.toml')) {
  console.error('Run oxide-native in the app directory containing Cargo.toml.');
  process.exitCode = 1;
} else if (command === 'start') start();
else build();
