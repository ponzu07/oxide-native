import {execFileSync, spawn} from 'node:child_process';
import {openSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

const name = 'oxide';
const image = 'system-images;android-36;google_apis;x86_64';
const avds = execFileSync('emulator', ['-list-avds'], {encoding: 'utf8'});
if (!avds.split('\n').includes(name)) {
  execFileSync('avdmanager', ['create', 'avd', '-n', name, '-k', image, '-d', 'pixel_7'], {
    input: 'no\n', stdio: ['pipe', 'inherit', 'inherit'],
  });
}
execFileSync('adb', ['start-server']);
const log = openSync('/tmp/oxide-emulator.log', 'w');
const child = spawn('emulator', [
  '-avd', name, '-no-window', '-no-audio', '-no-snapshot', '-no-boot-anim',
  '-gpu', 'off', '-feature', '-Vulkan', '-cores', '2', '-memory', '3072',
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
      execFileSync('adb', ['-e', 'shell', 'wm', 'size', '540x1200']);
      execFileSync('adb', ['-e', 'shell', 'wm', 'density', '210']);
      console.log('Android is ready.');
      process.exit(0);
    }
  } catch {
    // 起動直後はadbに端末がまだ登録されていない。
  }
}
throw new Error('Android did not start. See /tmp/oxide-emulator.log');
