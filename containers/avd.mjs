import {existsSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {availableParallelism, homedir} from 'node:os';
import {join} from 'node:path';

export function emulatorConfig(args, timeZone, cpus = availableParallelism()) {
  const standard = 'system-images;android-36;google_apis;x86_64';
  const [image = standard] = args;
  if (args.length > 1 || !/^system-images;android-[\w.-]+;[\w.-]+;[\w.-]+$/.test(image)) {
    throw new Error(`Pass the quoted system image name used by sdkmanager, e.g. '${standard}'.`);
  }
  const name = image === standard ? 'oxide' : image.replace('system-images;', 'oxide-').replaceAll(';', '-');
  // Android13は縮小したPixel 7の切り欠きを原寸で扱い、画面下のボタン座標が0になる。
  const device = image.split(';')[1] === 'android-33' ? 'medium_phone' : 'pixel_7';
  // UTCの自動判定で「/UTC」が渡るとAndroid10の初期設定が停止する。
  const timezoneArgs = timeZone === 'UTC' ? ['-timezone', 'Etc/UTC'] : [];
  // Android16は初回起動時にシステムUIの処理が間に合わないことがある。
  const cores = image.split(';')[1] === 'android-36' && cpus >= 3 ? 3 : 2;
  return {image, name, device, timezoneArgs, cores};
}

// 古いavdmanagerは37.2などのAPIを0と記録し、画面の取得やアプリの切り替えでOSが停止する。
export function repairTarget(name, image, env = process.env) {
  const target = image.split(';')[1];
  if (!/^android-\d+\.\d+$/.test(target)) return;
  const home = env.ANDROID_EMULATOR_HOME || env.ANDROID_USER_HOME || join(homedir(), '.android');
  const file = join(env.ANDROID_AVD_HOME || join(home, 'avd'), name + '.ini');
  if (!existsSync(file)) return;
  const current = readFileSync(file, 'utf8');
  const updated = current.replace(/^target=android-0$/m, 'target=' + target);
  if (current === updated) return;
  const pending = file + '.' + process.pid + '.tmp';
  writeFileSync(pending, updated, {flag: 'wx', mode: 0o600});
  renameSync(pending, file);
}

const surfaces = new Set([
  'com.android.systemui', 'com.android.documentsui', 'com.google.android.documentsui',
  'com.android.launcher3', 'com.google.android.apps.nexuslauncher',
]);

function startupFailure(adb) {
  const events = adb(['logcat', '-b', 'events', '-d', '-s', 'am_anr', 'am_crash']);
  for (const [, app] of events.matchAll(/\bam_(?:anr|crash)\s*:\s*\[\d+,\d+,([^,\n]+),/g)) {
    if (surfaces.has(app)) return app;
  }
  // ほかのアプリは停止ダイアログが操作を遮っているときだけ対象にする。
  const windows = adb(['shell', 'dumpsys', 'window']);
  return windows.match(/^\s*mCurrentFocus=Window\{[^\n}]* Application (?:Error|Not Responding): ([^}\n]+)/m)?.[1];
}

// Android16では起動完了の通知後にシステムUIが停止することがある。
export function restartIfStalled(name, adb, restarts) {
  // 起動時の通知だけを待ち、起動後にアプリが発行する通知は待たない。
  adb(['shell', 'am', 'wait-for-broadcast-barrier'], 150000);
  const app = startupFailure(adb);
  if (!app) return false;
  if (restarts >= 2) throw new Error('Android emulator failed to start ' + app + ' after two restarts.');
  if (adb(['emu', 'avd', 'name']).split(/\r?\n/)[0] !== name) {
    throw new Error('The connected emulator changed. Stopping the startup check.');
  }
  console.warn(app + ' stopped during startup. Restarting ' + name + '.');
  adb(['reboot']);
  adb(['wait-for-disconnect'], 80000);
  return true;
}
