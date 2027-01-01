import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

function checkPrebuild(cwd) {
  const prebuild = () => execFileSync(join(cwd, 'node_modules/.bin/expo'),
    ['prebuild', '--platform', 'all', '--no-clean', '--no-install'],
    {cwd, stdio: 'inherit', env: {...process.env, CI: '1', EXPO_OFFLINE: '1'}});
  const read = file => readFileSync(join(cwd, file), 'utf8');

  prebuild();
  const markers = ['android/keep.txt', 'ios/keep.txt'];
  for (const file of markers) writeFileSync(join(cwd, file), 'keep');
  prebuild();
  for (const file of markers) assert.equal(read(file), 'keep');
  assert.equal(read('android/app/build.gradle').match(/^def oxideNativeDir =/gm)?.length, 1);
  assert.equal(read('android/gradle.properties').match(/^reactNativeArchitectures=/gm)?.length, 1);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const main = manifest.match(/<activity\s[^>]*android:name="\.MainActivity"[^>]*>/)?.[0];
  const changes = main?.match(/android:configChanges="([^"]*)"/)?.[1].split('|') ?? [];
  for (const option of ['orientation', 'screenSize', 'uiMode', 'density', 'fontScale']) {
    assert.equal(changes.filter(value => value === option).length, 1, option);
  }
  const project = readdirSync(join(cwd, 'ios')).find(name => name.endsWith('.xcodeproj'));
  const settings = read(join('ios', project, 'project.pbxproj'));
  assert.equal(settings.match(/name = "Build oxide-native Rust library";/g)?.length, 1);
  assert.equal(settings.match(/liboxide_app\.a/g)?.length, 3);

  // ファイルが揃っていても、登録名が違うとリリース版でRustを呼び出せない。
  const codegen = join(cwd, 'node_modules/react-native/scripts/generate-codegen-artifacts.js');
  execFileSync(process.execPath, [codegen, '-p', cwd, '-t', 'all', '-o', cwd, '-f'], {cwd});
  const ios = 'build/generated/ios/ReactCodegen';
  const android = 'android/app/build/generated/source/codegen/jni/react/renderer/components/OxideNativeSpec';
  assert.match(read(ios + '/RCTModuleProviders.mm'), /@"OxideNativeCxx": @"OxideNativeProvider"/);
  for (const dir of [ios, android]) {
    const header = read(dir + '/OxideNativeSpecJSI.h');
    assert.match(header, /class JSI_EXPORT NativeOxideCxxSpec /);
    assert.match(header, /"OxideNativeCxx"/);
  }
}

// 移植版の依存先は公開版のままにし、一時コピーで配布候補との互換性を調べる。
function checkCatima(root, output, {name, version, filename, integrity}) {
  const cwd = join(root, 'apps', 'catima');
  cpSync('scripts/android.mjs', join(root, 'scripts', 'android.mjs'));
  for (const file of [
    'app.json', 'index.js', 'lib', 'src', 'test', 'Cargo.toml', 'Cargo.lock', 'package.json', 'package-lock.json',
  ]) {
    cpSync('apps/catima/' + file, join(cwd, file), {recursive: true});
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd, stdio: 'inherit'});
  const crate = join(root, `${name}-${version}`);
  run('cargo', 'add', '--path', crate);
  run('npm', 'install', '--save-exact', '--ignore-scripts', '--no-audit', '--no-fund', join(output, filename));
  const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked'], {cwd}));
  const rust = metadata.packages.find(pkg => pkg.name === name);
  assert.equal(rust.manifest_path, join(crate, 'Cargo.toml'));
  const installed = JSON.parse(readFileSync(join(cwd, 'node_modules', name, 'package.json'), 'utf8'));
  assert.equal(installed.version, version);
  // 公開版と同じバージョンでも、テストには今回作った配布物を使う。
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/' + name].integrity, integrity);
  run(join(cwd, 'node_modules/.bin/oxide-native'), 'doctor');
  run('npm', 'test');
  const sample = join(root, 'exchange.zip');
  run('node', 'test/exchange.mjs', 'make', sample);
  run('node', 'test/exchange.mjs', 'verify', sample);
}

// 依存先の版はロックファイルに揃え、ワークスペースのリンクを配布物に差し替える。
function installPackage(cwd, pkg, output, {name, filename, integrity}, lock) {
  pkg.overrides = JSON.parse(readFileSync('package.json', 'utf8')).overrides;
  const resolved = 'file:' + join(output, filename);
  pkg.dependencies[name] = resolved;
  const packages = Object.fromEntries(Object.entries(lock.packages)
    .filter(([path, item]) => path.startsWith('node_modules/') && !item.link));
  packages[''] = {name: pkg.name, version: pkg.version, dependencies: pkg.dependencies};
  packages['node_modules/' + name] = {...lock.packages['packages/' + name], resolved, integrity};
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg));
  writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify({
    name: pkg.name, version: pkg.version, lockfileVersion: lock.lockfileVersion, packages,
  }));
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd, stdio: 'inherit'});
  return join(cwd, 'node_modules/.bin/oxide-native');
}

function checkStarter(root, cli, output, tarball, lock, example = 'starter') {
  const cwd = join(root, example === 'todo' ? 'starter-todo' : example);
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd, stdio: 'inherit'});
  const {name, version} = tarball;
  const flags = example === 'starter' ? [] : ['--template', example];
  execFileSync(cli, ['init', cwd, ...flags], {cwd: root, stdio: 'inherit'});
  const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies[name], version);
  const manifest = join(cwd, 'Cargo.toml');
  const cargo = readFileSync(manifest, 'utf8');
  assert.ok(cargo.includes(`${name} = "=${version}"`));
  writeFileSync(manifest, cargo + `\n[patch.crates-io]\n${name} = { path = "../${name}-${version}" }\n`);
  const local = installPackage(cwd, pkg, output, tarball, lock);
  run('cargo', 'fmt', '--check');
  run('npm', 'run', 'build:js');
  run('npm', 'test', '--', '--locked');
  run(local, 'doctor');
  cpSync(`scripts/fixtures/${example}.test.js`, join(cwd, 'test/app.test.js'));
  run('node', '--test', 'test/app.test.js');
  checkPrebuild(cwd);
}

// 作業ツリーのパッケージを解決できない場所で、両方の配布物を使う。
export function checkInstall(output, tarball, lock) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'oxide install '));
  const cwd = join(root, 'todo');
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd, stdio: 'inherit'});
  const write = (file, data) => writeFileSync(join(cwd, file), data);
  const {name, version} = tarball;
  try {
    for (const file of ['src', 'assets', 'test/converted.test.js', 'index.js', 'app.json']) {
      cpSync('examples/todo/' + file, join(cwd, file), {recursive: true});
    }
    run('tar', '-xzf', join(output, `${name}-${version}.crate`), '-C', root);
    write('Cargo.toml', `[package]
name = "installed-todo"
version = "0.1.0"
edition = "2024"
[lib]
crate-type = ["cdylib", "staticlib"]
[dependencies]
oxide-native = { path = "../${name}-${version}", version = "=${version}" }
serde = { version = "1", features = ["derive"] }
`);

    const pkg = JSON.parse(readFileSync('examples/todo/package.json', 'utf8'));
    const cli = installPackage(cwd, pkg, output, tarball, lock);
    assert.equal(execFileSync(cli, ['--version'], {cwd, encoding: 'utf8'}).trim(), version);
    run('npm', 'run', 'build:js');
    run(cli, 'doctor');
    run('node', '--test', 'test/converted.test.js');
    checkPrebuild(cwd);

    // 日英の入力例をアプリに組み込み、イベントを受け取れる型か確認する。
    for (const file of ['README.md', 'README.ja.md']) {
      const blocks = readFileSync(file, 'utf8').matchAll(/^```rust\r?\n([\s\S]*?)^```\r?$/gm);
      const sample = [...blocks].find(([, code]) => code.includes('fn shops('));
      assert.ok(sample, `${file}に店舗の入力例がありません`);
      write('src/lib.rs', `use oxide_native::prelude::*;
${sample[1]}
type Shops = [String; 2];
fn view(names: &Shops) -> View<(usize, Edit)> { shops(names) }
fn update(names: &mut Shops, (index, action): (usize, Edit)) {
    if let Edit::Type(name) = action { names[index] = name; }
}
oxide_native::app!(Shops, update, view);
`);
      run('cargo', 'check', '--lib', '--locked', '--target', 'wasm32-unknown-unknown');
    }

    for (const sample of ['identifiers', 'rows', 'focus', 'messages', 'locked', 'search']) {
      cpSync('scripts/fixtures/' + sample + '.rs', join(cwd, 'src/lib.rs'));
      const file = sample + '.test.js';
      cpSync('scripts/fixtures/' + file, join(cwd, 'test', file));
      run('npm', 'run', 'build:js');
      run('node', '--test', 'test/' + file);
    }
    checkStarter(root, cli, output, tarball, lock);
    checkStarter(root, cli, output, tarball, lock, 'form');
    checkStarter(root, cli, output, tarball, lock, 'notes');
    checkStarter(root, cli, output, tarball, lock, 'todo');
    checkCatima(root, output, tarball);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}
