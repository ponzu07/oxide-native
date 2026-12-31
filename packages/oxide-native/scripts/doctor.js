'use strict';

const {spawnSync} = require('node:child_process');
const {existsSync, readFileSync, readdirSync, realpathSync} = require('node:fs');
const {createRequire} = require('node:module');
const {resolve} = require('node:path');
const satisfies = require('semver/functions/satisfies');
const {version, peerDependencies} = require('../package.json');

const wasm = 'wasm32-unknown-unknown';

function targetsFor(platform, arch = process.arch) {
  if (platform === 'android') return [wasm, ...Object.values(require('./android').rustTargets)];
  if (platform === 'ios') {
    const {rustTargets} = require('./ios');
    return [wasm, ...rustTargets('iphoneos', 'arm64'),
      ...rustTargets('iphonesimulator', arch === 'x64' ? 'x86_64' : 'arm64')];
  }
  return [wasm];
}

const read = path => JSON.parse(readFileSync(path, 'utf8'));

function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8', timeout: 15000, maxBuffer: 32 * 1024 * 1024,
    env: {...process.env, RUSTUP_AUTO_INSTALL: '0'},
  });
  if (result.error?.code === 'ENOENT') throw new Error(`Install Rust and put ${command} on PATH.`);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const lines = result.stderr.trim().split('\n');
    throw new Error(lines.find(line => line.startsWith('error')) || lines[0] || `${command} failed`);
  }
  return result.stdout.trim();
}

function checkPackages({ok, fail}) {
  const fromApp = createRequire(resolve('package.json'));
  try {
    read('package.json');
  } catch {
    fail('Run doctor in the app directory with a valid package.json.');
  }
  let installed;
  for (const [name, range] of Object.entries({'oxide-native': version, ...peerDependencies})) {
    let found;
    try {
      found = read(fromApp.resolve(name + '/package.json')).version;
    } catch {
      fail(`Cannot resolve ${name}. Run npm install in the app directory.`);
      continue;
    }
    if (name === 'oxide-native') installed = found;
    if (!satisfies(found, range)) {
      fail(`npm ${name} ${found}. Expected ${range}. Install a compatible version and run the app's local CLI.`);
    } else {
      ok(`npm ${name} ${found}`);
    }
  }
  return installed;
}

function checkPlugin({ok, warn, fail}) {
  const dynamic = ['app.config.ts', 'app.config.js', 'app.config.mjs', 'app.config.cjs'].find(existsSync);
  if (dynamic) {
    warn(`Check that ${dynamic} includes "oxide-native" in expo.plugins. Doctor skips dynamic configuration.`);
    return;
  }
  const path = existsSync('app.config.json') ? 'app.config.json' : 'app.json';
  let config;
  try {
    config = read(path);
  } catch {
    fail(`Cannot read ${path}. Add "oxide-native" to expo.plugins in a valid Expo configuration.`);
    return;
  }
  const plugins = (config?.expo ?? config)?.plugins;
  if (!Array.isArray(plugins) || !plugins.some(plugin => {
    const name = Array.isArray(plugin) ? plugin[0] : plugin;
    return name === 'oxide-native' || name === 'oxide-native/app.plugin.js';
  })) {
    fail(`Add "oxide-native" to expo.plugins in ${path} for native builds.`);
    return;
  }
  ok(`Expo plugin in ${path}`);
}

function checkTarget({ok, fail}, target) {
  let lib;
  try {
    lib = run('rustc', ['--print', 'target-libdir', '--target', target]);
  } catch (error) {
    fail(`rustc for ${target}. ${error.message}`);
    return;
  }
  // rustcはターゲットが未導入でも予定のパスを返す。
  try {
    if (readdirSync(lib).some(file => /^libstd-.*\.rlib$/.test(file))) {
      ok(`Rust target ${target}`);
      return;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      fail(`Cannot read the Rust target directory for ${target}. ${error.message}`);
      return;
    }
  }
  fail(`Missing Rust target. Run rustup target add ${target}.`);
}

function checkCrate({ok, warn, fail}, installed, targets) {
  if (!existsSync('Cargo.toml')) {
    fail('Run doctor in the app directory containing Cargo.toml. For a new library, run cargo init --lib.');
    return;
  }
  const manifest = realpathSync('Cargo.toml');
  const expected = installed ?? version;
  const fix = `Use cargo add oxide-native@=${expected} or point Cargo.toml to the matching local crate.`;
  for (const target of targets) {
    const metadata = getMetadata(target, fail);
    if (!metadata) return;
    const app = metadata.packages.find(pkg => pkg.manifest_path === manifest);
    if (!app) {
      fail('Run doctor in the app crate directory, inside the Cargo workspace.');
      return;
    }
    if (target === wasm) {
      const lib = app.targets.find(t => t.kind.some(kind => ['lib', 'rlib', 'cdylib', 'staticlib', 'dylib'].includes(kind)));
      if (!lib) fail('Add src/lib.rs or set the library path under [lib] in Cargo.toml.');
      else if (!['cdylib', 'staticlib'].every(type => lib.crate_types.includes(type))) {
        warn('Set crate-type = ["cdylib", "staticlib"] under [lib] in Cargo.toml.');
      }
      const declared = app.dependencies.filter(dep => dep.name === 'oxide-native' && dep.kind === null);
      if (!declared.length) {
        fail(`Missing oxide-native in [dependencies]. ${fix}`);
        return;
      }
      if (!metadata.resolve && declared.length === 1) {
        const {req} = declared[0];
        if (req.startsWith('=') && req.slice(1) !== expected) fail(`Cargo.toml requests oxide-native ${req}. ${fix}`);
      }
    }
    if (!metadata.resolve) return;
    checkVersion(metadata, app, target, expected, fix, ok, fail);
  }
}

function getMetadata(target, fail) {
  const args = ['metadata', '--format-version', '1', '--frozen', '--filter-platform', target];
  let metadata;
  try {
    metadata = JSON.parse(run('cargo', args));
  } catch (error) {
    // ロックファイルやキャッシュがなくても、アプリの宣言までは確認する。
    try {
      metadata = JSON.parse(run('cargo', [...args, '--no-deps']));
    } catch {
      fail(`Cannot inspect Cargo.toml. ${error.message}`);
      return;
    }
    fail(`Cannot verify the locked Rust dependencies for ${target} offline. Run cargo fetch and retry. ${error.message}`);
  }
  return metadata;
}

function checkVersion(metadata, app, target, expected, fix, ok, fail) {
  // ワークスペースの別のアプリや開発用の依存先にある同名のクレートを除く。
  const node = metadata.resolve.nodes.find(node => node.id === app.id);
  const dependencies = new Set(node.deps.filter(dep => dep.dep_kinds.some(k => k.kind === null)).map(dep => dep.pkg));
  const crates = metadata.packages.filter(pkg => pkg.name === 'oxide-native' && dependencies.has(pkg.id));
  if (!crates.length) {
    fail(`The app does not use oxide-native for ${target}. ${fix}`);
    return;
  }
  const suffix = target === wasm ? '' : ' for ' + target;
  for (const crate of crates) {
    if (crate.version === expected) ok(`Rust oxide-native ${crate.version}${suffix}`);
    else fail(`Rust oxide-native ${crate.version} differs from npm ${expected}${suffix}. ${fix}`);
  }
}

exports.targetsFor = targetsFor;
exports.doctor = function doctor(platform) {
  let failed = false;
  const report = {
    ok: message => console.log('OK  ', message),
    warn: message => console.log('WARN', message),
    fail(message) {
      failed = true;
      console.error('FAIL', message);
    },
  };
  const installed = checkPackages(report);
  checkPlugin(report);
  const targets = targetsFor(platform);
  for (const target of targets) checkTarget(report, target);
  checkCrate(report, installed, targets);
  return failed ? 1 : 0;
};
