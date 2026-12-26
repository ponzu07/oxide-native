import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const npmPackage = JSON.parse(readFileSync('packages/oxide-native/package.json', 'utf8'));
const metadata = JSON.parse(execFileSync('cargo', [
  'metadata', '--locked', '--no-deps', '--format-version', '1',
]));
const crate = metadata.packages.find(pkg => pkg.name === 'oxide-native');
assert.equal(npmPackage.name, crate.name);
assert.equal(npmPackage.version, crate.version, 'npmとCargoのバージョンが一致しません');
assert.match(crate.version, /^\d+\.\d+\.\d+$/, '安定版のバージョンを指定してください');
const tag = `v${crate.version}`;
if (process.argv[2]) assert.equal(process.argv[2], tag, 'タグと配布バージョンが一致しません');
assert.deepEqual(crate.publish, ['crates-io']);
assert.equal(npmPackage.publishConfig.registry, 'https://registry.npmjs.org/');
assert.equal(npmPackage.publishConfig.access, 'public');

// 公開済みの版も再検証できるように、npmでは配布物を作る段階まで確認する。
const [tarball] = JSON.parse(execFileSync('npm', [
  'pack', '--workspace', 'packages/oxide-native', '--dry-run', '--json', '--ignore-scripts',
]));
assert.equal(tarball.name, crate.name);
assert.equal(tarball.version, crate.version);
const files = tarball.files.map(file => file.path);
for (const path of [
  npmPackage.main, npmPackage.bin['oxide-native'], 'app.plugin.js', 'react-native.config.js',
  'src/converted.js', 'src/fabric.js', 'src/session.js',
  'scripts/android.js', 'scripts/cargo.js', 'android/CMakeLists.txt', 'android/OxideNative.cpp',
  'android/OxideNative.h', 'android/specs/NativeOxide.ts', 'README.md',
  'scripts/ios.js', 'ios/OxideNativeProvider.mm', 'OxideNative.podspec',
]) assert.ok(files.includes(path), `npmの配布物に${path}がありません`);

const cargoArgs = ['--locked', '--package', crate.name, '--allow-dirty'];
const crateFiles = execFileSync('cargo', ['package', '--list', ...cargoArgs], {encoding: 'utf8'}).split(/\r?\n/);
for (const name of ['LICENSE-MIT', 'LICENSE-APACHE']) {
  assert.ok(files.includes(name) && crateFiles.includes(name), `配布物に${name}がありません`);
  for (const dir of ['crates', 'packages']) {
    assert.deepEqual(readFileSync(`${dir}/oxide-native/${name}`), readFileSync(name));
  }
}

execFileSync('cargo', ['publish', '--dry-run', '--registry', 'crates-io', ...cargoArgs], {stdio: 'inherit'});
console.log(`${tag}の配布内容を確認しました。公開はしていません。`);
