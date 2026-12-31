#!/usr/bin/env node
'use strict';

const {execFileSync, spawn} = require('node:child_process');
const {existsSync} = require('node:fs');
const {createRequire} = require('node:module');
const path = require('node:path');
const {gzipSync} = require('node:zlib');
const {createBuilder} = require('./cargo');
const {createWriter} = require('./convert');
const {watchSources} = require('./watch');

const write = createWriter(path.resolve('generated/app.mjs'));

const builder = createBuilder('wasm32-unknown-unknown', 'cdylib');

function build() {
  const sources = new Set();
  const wasm = builder.build(sources);
  const js = write(wasm);
  console.log(js ? `Rust → JS: ${js.length} bytes (${gzipSync(js).length} gzip)` : 'Rust → JS: unchanged');
  return {sources, wasm};
}

function start() {
  const parent = process.ppid;
  let parentTimer;
  const fromApp = createRequire(path.resolve('package.json'));
  const cli = path.join(path.dirname(fromApp.resolve('expo/package.json')), 'bin/cli');
  const workspace = execFileSync('cargo', ['locate-project', '--workspace', '--message-format', 'plain'],
    {encoding: 'utf8'}).trim();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  function cancelStartup(signal) {
    watcher.close();
    builder.close();
    process.kill(process.pid, signal);
  }
  for (const signal of signals) process.once(signal, cancelStartup);
  const watcher = watchSources(workspace, build, {
    failFast: !!process.env.CI && process.env.CI !== 'false',
    onReady() {
      const preload = ['--require', require.resolve('./metro-watch')];
      const child = spawn(process.execPath, [...preload, cli, 'start', '--go', ...process.argv.slice(3)], {
        stdio: 'inherit',
      });
      // コンテナから起動元にだけ終了要求が届いた場合も、Expoがポートを解放するまで待つ。
      for (const signal of signals) process.off(signal, cancelStartup);
      let stopping;
      function stop(signal) {
        if (stopping) return;
        stopping = signal;
        watcher.close();
        child.kill(signal);
      }
      for (const signal of signals) process.on(signal, stop);
      child.on('error', error => console.error(error.message));
      child.on('close', code => {
        clearInterval(parentTimer);
        for (const signal of signals) process.off(signal, stop);
        if (stopping) {
          builder.close();
          process.kill(process.pid, stopping);
        } else {
          watcher.close();
          process.exitCode = code ?? 1;
        }
      });
    },
  });
  // npmが途中のシェルだけを止めた場合も、コンパイル待ちやExpoを残さない。
  if (process.env.npm_lifecycle_event && process.platform !== 'win32') {
    parentTimer = setInterval(() => {
      if (process.ppid !== parent) {
        clearInterval(parentTimer);
        process.kill(process.pid, 'SIGTERM');
      }
    }, 500).unref();
  }
}

const command = process.argv[2];
const usage = 'Usage: oxide-native build | start [Expo options] | doctor [--platform android|ios] | init <directory> [--template counter|form|notes|todo] [--app-id <id>] [--name <display-name>] [--icon <file.png>]';
if (command === '--version' || command === '-v') {
  console.log(require('../package.json').version);
} else if (command === '--help' || command === '-h' ||
           (['init', 'doctor'].includes(command) && ['--help', '-h'].includes(process.argv[3]))) {
  console.log(usage);
  console.log('  init    Create a Rust and Expo app in a new or empty directory. Defaults to counter.');
  console.log('          Use form for keyboard navigation, notes for multiline editing, or todo for a saved task list.');
  console.log('          Use --app-id org.example.demo to set the Android and iOS application ID.');
  console.log('          Use --name "My Notes" for a display name independent of the directory.');
  console.log('          Use --icon icon.png to copy a square PNG into the app for Android and iOS.');
  console.log('  doctor  Check installed versions, Expo configuration and Rust targets offline.');
  console.log('          Add --platform android or --platform ios to include native Rust targets.');
} else if (command === 'init' && process.argv[3] && !process.argv[3].startsWith('-')) {
  try {
    const {values} = require('node:util').parseArgs({
      args: process.argv.slice(4),
      options: {
        template: {type: 'string', multiple: true},
        'app-id': {type: 'string', multiple: true},
        name: {type: 'string', multiple: true},
        icon: {type: 'string', multiple: true},
      },
    });
    if (Object.values(values).some(items => items.length > 1)) throw new Error(usage);
    require('./init').init(process.argv[3], values.template?.[0], values['app-id']?.[0], values.name?.[0], values.icon?.[0]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (command === 'doctor' && (process.argv.length === 3 ||
           (process.argv.length === 5 && process.argv[3] === '--platform' && ['android', 'ios'].includes(process.argv[4])))) {
  process.exitCode = require('./doctor').doctor(process.argv[4]);
} else if (!['build', 'start'].includes(command)) {
  console.error(usage);
  process.exitCode = 1;
} else if (!existsSync('Cargo.toml')) {
  console.error('Run oxide-native in the app directory containing Cargo.toml.');
  process.exitCode = 1;
} else {
  try {
    if (command === 'start') start();
    else build();
  } catch (error) {
    if (!error.watchInputs) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
