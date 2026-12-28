'use strict';

const assert = require('node:assert/strict');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {emulatorConfig, repairTarget} = require('../../../containers/avd.mjs');
const {parseScreen} = require('../../../scripts/android.mjs');

test('標準端末を再利用し、Androidの版やページサイズが違う端末を区別する', () => {
  const standard = emulatorConfig([], 'Asia/Tokyo');
  assert.equal(standard.name, 'oxide');
  assert.equal(standard.device, 'pixel_7');
  assert.deepEqual(emulatorConfig([standard.image], 'Asia/Tokyo'), standard);
  assert.equal(emulatorConfig(['system-images;android-36;google_apis_ps16k;x86_64']).name,
    'oxide-android-36-google_apis_ps16k-x86_64');
  assert.equal(emulatorConfig(['system-images;android-33;default;x86_64']).device, 'medium_phone');
  assert.throws(() => emulatorConfig(['android-33']), /sdkmanager/);
  assert.throws(() => emulatorConfig([standard.image, '--wipe-data']), /sdkmanager/);
});

test('Android10の初期設定でUTCを正規化し、日本時間の自動判定は保つ', () => {
  const args = ['system-images;android-29;default;x86_64'];
  assert.deepEqual(emulatorConfig(args, 'UTC').timezoneArgs, ['-timezone', 'Etc/UTC']);
  assert.deepEqual(emulatorConfig(args, 'Asia/Tokyo').timezoneArgs, []);
});

test('小数付きのAPIを0と記録した仮想端末だけを直し、既存の設定を保つ', t => {
  const dir = mkdtempSync(join(tmpdir(), 'oxide-avd-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = join(dir, 'example.ini');
  const original = 'avd.ini.encoding=UTF-8\r\npath=/tmp/Example AVD\r\ntarget=android-0\r\n';
  writeFileSync(file, original);
  function prepare(version) {
    repairTarget('example', 'system-images;android-' + version + ';default;x86_64', {ANDROID_AVD_HOME: dir});
    return readFileSync(file, 'utf8');
  }
  assert.equal(prepare('36'), original);
  const corrected = original.replace('android-0', 'android-37.2');
  assert.equal(prepare('37.2'), corrected);
  assert.equal(prepare('37.2'), corrected);
  assert.equal(prepare('37.0'), corrected);
});

test('Androidの操作テストで引用符入りの表示名と改行を復元する', () => {
  const xml = `<hierarchy>
    <node content-desc='保管, "会員証"' text="A &amp; B&#10;C&#xa;D" bounds="[2,10][102,30]"/>
    <node text="&lt;1&gt; &amp;quot; &quot;x&quot; &apos; " bounds="[-10,10][90,20]"/>
  </hierarchy>`;
  assert.deepEqual(parseScreen(xml), [
    {'content-desc': '保管, "会員証"', text: 'A & B\nC\nD', bounds: '[2,10][102,30]', x: 52, y: 20},
    {text: `<1> &quot; "x" ' `, bounds: '[-10,10][90,20]', x: 40, y: 15},
  ]);
  assert.deepEqual(parseScreen(xml.slice(0, -1)), []);
});
