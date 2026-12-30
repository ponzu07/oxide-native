'use strict';

const assert = require('node:assert/strict');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {emulatorConfig, repairTarget, restartIfStalled} = require('../../../containers/avd.mjs');
const {parseScreen} = require('../../../scripts/android.mjs');

test('標準端末を再利用し、Androidの版やページサイズが違う端末を区別する', () => {
  const standard = emulatorConfig([], 'Asia/Tokyo');
  assert.equal(standard.name, 'oxide');
  assert.equal(standard.device, 'pixel_7');
  assert.equal(emulatorConfig([], 'UTC', 2).cores, 2);
  assert.equal(emulatorConfig([], 'UTC', 3).cores, 3);
  assert.equal(emulatorConfig(['system-images;android-36;google_apis_ps16k;x86_64'], 'UTC', 16).cores, 3);
  assert.equal(emulatorConfig(['system-images;android-33;default;x86_64'], 'UTC', 3).cores, 2);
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

function startup(events, device = 'oxide', focus = '') {
  const calls = [];
  function adb(args) {
    calls.push(args.join(' '));
    if (args[0] === 'logcat') return events;
    if (args[1] === 'dumpsys') return focus;
    if (args[0] === 'emu') return device + '\r\nOK\r\n';
    return '';
  }
  return {adb, calls};
}

test('初期設定の通知を待ち、他のアプリの停止では仮想端末を再起動しない', () => {
  const {adb, calls} = startup('I am_anr  : [0,100,com.android.phone,0,waiting for com.android.systemui]');
  assert.equal(restartIfStalled('oxide', adb, 0), false);
  assert.equal(calls[0], 'shell am wait-for-broadcast-barrier');
  assert.ok(calls[1].startsWith('logcat'));
  assert.equal(calls[2], 'shell dumpsys window');
  assert.equal(calls.length, 3);
});

test('初回起動中に画面を覆う停止ダイアログと過去の記録を区別する', () => {
  const crash = 'I am_crash: [679,0,com.google.android.bluetooth,550026821,Native crash,Aborted,unknown,0,0]';
  for (const dialog of ['Application Error', 'Application Not Responding']) {
    const error = 'Window{ec24422 u0 ' + dialog + ': com.google.android.bluetooth}';
    const {adb} = startup(crash, 'oxide', '  mCurrentFocus=' + error);
    assert.equal(restartIfStalled('oxide', adb, 0), true);
    const stale = startup(crash, 'oxide', '  mLastFocus=' + error + '\n  mCurrentFocus=Window{0 u0 com.android.launcher3/...}');
    assert.equal(restartIfStalled('oxide', stale.adb, 0), false);
  }
});

test('システム画面が停止したら起動した仮想端末だけを再起動し、切断を待つ', () => {
  for (const event of [
    'I am_anr  : [0,100,com.android.systemui,0,KeyguardService]',
    'I am_crash: [0,200,com.android.documentsui,0,Exception]',
    'I am_anr  : [0,400,com.google.android.apps.nexuslauncher,0,Launcher]',
  ]) {
    const {adb, calls} = startup(event);
    assert.equal(restartIfStalled('oxide', adb, 1), true);
    assert.deepEqual(calls.slice(-3), ['emu avd name', 'reboot', 'wait-for-disconnect']);
  }
});

test('操作先が変わったときや再起動の上限では、仮想端末を操作せずに失敗する', () => {
  const event = 'I am_anr  : [0,234,com.android.systemui,0,Unresponsive]';
  for (const [name, count] of [['other', 0], ['oxide', 2]]) {
    const {adb, calls} = startup(event, name);
    assert.throws(() => restartIfStalled('oxide', adb, count), /emulator/);
    assert.ok(!calls.includes('reboot'));
  }
  const timeout = () => { throw new Error('Connection lost'); };
  assert.throws(() => restartIfStalled('oxide', timeout, 0), /Connection lost/);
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
