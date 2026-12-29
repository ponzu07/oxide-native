import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

// Xcodeと同じビルド処理を使い、Linuxでも実機用とシミュレーター用の取り違えを検出する。
const host = execFileSync('rustc', ['-vV'], {encoding: 'utf8'}).match(/^host: (.+)$/m)[1];
const sysroot = execFileSync('rustc', ['--print', 'sysroot'], {encoding: 'utf8'}).trim();
const tools = join(sysroot, 'lib', 'rustlib', host, 'bin');
if (!existsSync(join(tools, 'llvm-nm'))) throw new Error('Run rustup component add llvm-tools-preview.');
const llvm = (name, ...args) => execFileSync(join(tools, 'llvm-' + name), args, {
  stdio: 'pipe', maxBuffer: 32 * 1024 * 1024,
});

const pkg = resolve('packages/oxide-native');
const types = readFileSync(join(pkg, 'src/index.d.ts'), 'utf8');
const expected = [...types.matchAll(/\b(oxide_\w+)\(/g)].map(match => match[1]).sort();
assert.ok(expected.includes('oxide_start'));
const podspec = readFileSync(join(pkg, 'OxideNative.podspec'), 'utf8');
const minimum = podspec.match(/ios: '([\d.]+)'/)[1];

for (const app of ['counter', 'todo']) {
  for (const [platform, arch] of [['iphoneos', 'arm64'], ['iphonesimulator', 'arm64'], ['iphonesimulator', 'x86_64']]) {
    const out = resolve('target/ios-libs', [app, platform, arch].join('-'));
    const archive = out + '.a';
    execFileSync(process.execPath, [join(pkg, 'scripts/ios.js'), archive], {
      cwd: resolve('examples', app), stdio: 'inherit',
      env: {...process.env, PLATFORM_NAME: platform, ARCHS: arch, IPHONEOS_DEPLOYMENT_TARGET: minimum},
    });
    const symbols = llvm('nm', '--defined-only', '--extern-only', archive).toString();
    const exported = [...symbols.matchAll(/\bT _(oxide_\w+)$/gm)].map(match => match[1]).sort();
    assert.deepEqual(exported, expected, archive);

    // 同じarm64でも端末とシミュレーターのオブジェクトはリンク時に交換できない。
    const object = llvm('ar', 't', archive).toString().split('\n').find(name => name.startsWith(app + '-'));
    assert.ok(object, archive);
    writeFileSync(out + '.o', llvm('ar', 'p', archive, object));
    const header = llvm('objdump', '--macho', '--private-headers', out + '.o').toString();
    assert.equal(header.match(/MH_MAGIC_64\s+(\w+)/)?.[1], arch.toUpperCase(), archive);
    assert.equal(header.match(/platform\s+(\w+)/)?.[1], platform === 'iphoneos' ? 'ios' : 'iossimulator', archive);
    assert.equal(header.match(/minos\s+([\d.]+)/)?.[1], minimum, archive);
    console.log(app, platform, arch, 'minimum iOS', minimum, exported.length, 'exports OK');
  }
}
