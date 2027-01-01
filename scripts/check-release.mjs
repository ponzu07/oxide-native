import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {checkInstall} from './check-install.mjs';

const npmPackage = JSON.parse(readFileSync('packages/oxide-native/package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const metadata = JSON.parse(execFileSync('cargo', [
  'metadata', '--locked', '--no-deps', '--format-version', '1',
]));
const crate = metadata.packages.find(pkg => pkg.name === 'oxide-native');
assert.equal(npmPackage.name, crate.name);
assert.equal(npmPackage.version, crate.version, 'npmとCargoのバージョンが一致しません');
assert.equal(lock.packages['packages/oxide-native'].version, crate.version, 'npmのロックファイルを更新してください');
assert.match(crate.version, /^\d+\.\d+\.\d+$/, '安定版のバージョンを指定してください');
const tag = `v${crate.version}`;
if (process.argv[2]) assert.equal(process.argv[2], tag, 'タグと配布バージョンが一致しません');
assert.deepEqual(crate.publish, ['crates-io']);
assert.equal(npmPackage.publishConfig.registry, 'https://registry.npmjs.org/');
assert.equal(npmPackage.publishConfig.access, 'public');

for (const path of ['README.md', 'README.ja.md', 'packages/oxide-native/README.md', 'crates/oxide-native/README.md']) {
  const readme = readFileSync(path, 'utf8');
  for (const pin of ['@', '@=']) {
    assert.ok(readme.includes(`${crate.name}${pin}${crate.version}`), `${path}の導入手順を更新してください`);
  }
}

const output = join(metadata.target_directory, 'package');
mkdirSync(output, {recursive: true});
const [tarball] = JSON.parse(execFileSync('npm', [
  'pack', '--workspace', 'packages/oxide-native', '--pack-destination', output, '--json', '--ignore-scripts',
]));
assert.equal(tarball.name, crate.name);
assert.equal(tarball.version, crate.version);
// 公開ジョブと同じ場所で予行し、検証に使うアーカイブと照合する。
const preview = JSON.parse(execFileSync('npm', [
  'publish', '--dry-run', '--offline', '--access', 'public', '--ignore-scripts', '--json',
], {cwd: 'packages/oxide-native'}));
const publication = preview[npmPackage.name] ?? preview;
assert.equal(publication.id, tarball.id);
assert.ok(tarball.integrity);
assert.equal(publication.integrity, tarball.integrity, 'npmで公開予定の内容が検証用の配布物と異なります');
const files = tarball.files.map(file => file.path);
for (const path of [
  npmPackage.main, npmPackage.types, npmPackage.bin['oxide-native'], 'app.plugin.js', 'react-native.config.js',
  'src/converted.js', 'src/fabric.js', 'src/protocol.js', 'src/session.js',
  'scripts/android.js', 'scripts/cargo.js', 'android/CMakeLists.txt', 'android/OxideNative.cpp',
  'android/OxideNative.h', 'android/specs/NativeOxide.ts', 'README.md',
  'scripts/metro-watch.js', 'scripts/convert.js',
  'scripts/ios.js', 'scripts/watch.js', 'scripts/doctor.js', 'ios/OxideNativeProvider.mm', 'OxideNative.podspec',
  'scripts/init.js', 'scripts/template/index.js', 'scripts/template/lib.rs', 'scripts/template/form.rs',
  'scripts/template/notes.rs', 'scripts/template/notes.js',
  'scripts/template/todo.rs', 'scripts/template/todo.js',
]) assert.ok(files.includes(path), `npmの配布物に${path}がありません`);

const cargoArgs = ['--locked', '--package', crate.name, '--allow-dirty'];
const crateFiles = execFileSync('cargo', ['package', '--list', ...cargoArgs], {encoding: 'utf8'}).split(/\r?\n/);
for (const path of ['Cargo.toml', 'src/lib.rs', 'src/runtime.rs', 'src/view.rs', 'README.md']) {
  assert.ok(crateFiles.includes(path), `crateの配布物に${path}がありません`);
}
for (const name of ['LICENSE-MIT', 'LICENSE-APACHE']) {
  assert.ok(files.includes(name) && crateFiles.includes(name), `配布物に${name}がありません`);
  for (const dir of ['crates', 'packages']) {
    assert.deepEqual(readFileSync(`${dir}/oxide-native/${name}`), readFileSync(name));
  }
}

execFileSync('cargo', ['package', '--no-verify', ...cargoArgs], {stdio: 'inherit'});
checkInstall(output, tarball, lock);
execFileSync('cargo', ['publish', '--dry-run', '--registry', 'crates-io', ...cargoArgs], {stdio: 'inherit'});
console.log(`${tag}の配布内容を確認しました。公開はしていません。`);
