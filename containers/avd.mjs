import {existsSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

export function emulatorConfig(args, timeZone) {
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
  return {image, name, device, timezoneArgs};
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
