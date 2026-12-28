import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {openSync, realpathSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {emulatorConfig, repairTarget} from './avd.mjs';

const {image, name, device, timezoneArgs} = emulatorConfig(
  process.argv.slice(2), Intl.DateTimeFormat().resolvedOptions().timeZone,
);
const camera = process.env.OXIDE_CAMERA_IMAGE;
const cameraArgs = camera ? ['-camera-back', 'imagefile:' + realpathSync(camera)] : [];
// adb -eはエミュレーターが2台あると操作先を選べない。
execFileSync('adb', ['start-server']);
if (/^emulator-\d+\s/m.test(execFileSync('adb', ['devices'], {encoding: 'utf8'}))) {
  throw new Error('Stop the running Android emulator before starting another.');
}
const avds = execFileSync('emulator', ['-list-avds'], {encoding: 'utf8'});
if (!avds.split('\n').includes(name)) {
  execFileSync('avdmanager', ['create', 'avd', '-n', name, '-k', image, '-d', device], {
    input: 'no\n', stdio: ['pipe', 'inherit', 'inherit'],
  });
}
repairTarget(name, image);
// 起動直後に画面サイズを変えると、システムUIの表示とタップ位置がずれることがある。
const size = '540x1200';
const scale = spawnSync('emulator', ['-help-lcd-scaling-factor'], {stdio: 'ignore'}).status === 0
  ? ['-lcd-scaling-factor', '0.5'] : [];
const log = openSync('/tmp/oxide-emulator.log', 'w');
const child = spawn('emulator', [
  '-avd', name, '-no-window', '-no-audio', '-no-snapshot', '-no-boot-anim',
  '-gpu', 'off', '-feature', '-Vulkan', '-cores', '2', '-memory', '3072',
  '-skin', size, ...scale, ...timezoneArgs, ...cameraArgs,
], {detached: true, stdio: ['ignore', log, log]});
child.unref();
for (let i = 0; i < 150; i++) {
  await sleep(2000);
  if (child.exitCode !== null || child.signalCode) {
    throw new Error(`Emulator exited (${child.signalCode ?? child.exitCode}). See /tmp/oxide-emulator.log`);
  }
  try {
    const ready = execFileSync('adb', ['-e', 'shell', 'getprop', 'sys.boot_completed'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    });
    if (ready.trim() === '1') {
      // 古いエミュレーターと、前回の設定が残っている端末だけ補正する。
      for (const [key, value] of [['size', size], ['density', '210']]) {
        const args = ['-e', 'shell', 'wm', key];
        const current = execFileSync('adb', args, {encoding: 'utf8', timeout: 5000}).trim();
        if (!current.endsWith(': ' + value)) execFileSync('adb', [...args, value], {timeout: 5000});
      }
      console.log('Android is ready.');
      process.exit(0);
    }
  } catch {
    // 起動直後はadbに端末がまだ登録されていない。
  }
}
throw new Error('Android did not start. See /tmp/oxide-emulator.log');
