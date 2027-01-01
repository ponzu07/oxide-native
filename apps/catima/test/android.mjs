// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {strToU8, zipSync} from 'fflate';
import {PNG} from 'pngjs';
import {parseScreen} from '../../../scripts/android.mjs';
import controls from './android-controls.js';
import {barcodePng} from '../lib/barcode.js';
import {decode, examples} from './decode.js';
import {parseShareUrl, shareUrl} from '../lib/transfer.js';

const expoGo = process.argv.includes('--expo-go');
const camera = process.argv.includes('--camera');
assert.ok(!camera || !expoGo, '仮想カメラの確認にはAPKを使用してください');
const app = expoGo ? 'host.exp.exponent' : 'dev.oxidenative.catima';
const adb = (...args) => execFileSync('adb', ['-e', ...args], {timeout: 40000, maxBuffer: 8 * 1024 * 1024});
const shell = (...args) => adb('shell', ...args).toString();
const documents = controls.documentFiles(shell);
const sdk = Number(shell('getprop', 'ro.build.version.sdk'));
const android7 = sdk < 26;

function screen(pkg = app) {
  const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString();
  return parseScreen(xml).filter(n => pkg === null || n.package === pkg);
}

async function waitForNode(select, attempts = 5) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await wait(400);
    const node = select();
    if (node) return node;
  }
}

async function find(label, attempts = 5, filter = () => true) {
  const matches = n => filter(n) && (n['content-desc'] === label || n.text === label);
  const node = await waitForNode(() => screen().find(matches), attempts);
  assert.ok(node, '画面に見つかりません ' + label);
  return node;
}

const isInput = node => node.class === 'android.widget.EditText';

async function press(label) {
  // 検索語がカード名と一致しても、検索欄をタップしない。
  const {x, y} = await find(label, 5, n => !isInput(n));
  shell('input', 'tap', x, y);
}

async function type(label, value) {
  await typeInto(await find(label, 5, isInput), value);
}

async function typeInto({x, y}, value) {
  shell('input', 'tap', x, y);
  await wait(750);
  shell('input', 'text', value);
  await wait(400);
  if (/mInputShown=true/.test(shell('dumpsys', 'input_method'))) {
    shell('input', 'keyevent', 'KEYCODE_BACK');
    await wait(400);
  }
}

async function restart() {
  shell('input', 'keyevent', 'KEYCODE_HOME');
  await wait(800);
  shell('am', 'force-stop', app);
  await wait(1200);
  if (expoGo) {
    const url =
      'exp://127.0.0.1:8081?__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1';
    shell("am start -W -a android.intent.action.VIEW -d '" + url + "' " + app);
  } else {
    shell('am', 'start', '-W', '-n', app + '/.MainActivity');
  }
  await find('Catima', 12);
}

async function withDocument(path, check) {
  const name = 'ox' + Date.now().toString(36) + path.slice(-4);
  const destination = '/sdcard/Download/' + name;
  adb('push', path, destination);
  try {
    documents.touch(destination);
    shell(
      'am',
      'broadcast',
      '-a',
      'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
      '-d',
      'file://' + destination,
    );
    await check(name);
    assert.equal(
      Number(shell('stat', '-c', '%s', destination)),
      statSync(path).size,
      '元のファイルが変化しました',
    );
  } finally {
    documents.remove(destination);
  }
}

const drawer = n => /Show roots|ルートを表示|ナビゲーション.*表示/.test(n['content-desc']);

const picker = () => screen(null).filter(n => n.package?.endsWith('documentsui'));
let hideAfterTest = false;

async function setLegacyStorage(visible) {
  const more = n => /More options|その他のオプション/.test(n['content-desc']);
  const show = n => /Show internal storage|内部ストレージを表示/i.test(n.text);
  const hide = n => /Hide internal storage|内部ストレージを非表示/i.test(n.text);
  // 初回は保存場所の一覧が手前にあり、最初のタップで閉じる。
  const option = await waitForNode(() => {
    const items = picker();
    const setting = items.find(n => show(n) || hide(n));
    if (setting) return setting;
    const menu = items.find(more);
    if (menu) shell('input', 'tap', menu.x, menu.y);
  });
  assert.ok(option, '内部ストレージの表示設定が見つかりません');
  if (show(option) === visible) {
    shell('input', 'tap', option.x, option.y);
    return true;
  }
  shell('input', 'keyevent', 'KEYCODE_BACK');
  return false;
}

async function selectLegacyRoot(match) {
  const item = await waitForNode(() => {
    const nodes = picker();
    const root = nodes.find(n => n['resource-id'] === 'android:id/title' && match(n.text));
    if (root) return root;
    const menu = nodes.find(drawer);
    if (menu) shell('input', 'tap', menu.x, menu.y);
  });
  assert.ok(item, 'ファイルの保存場所を選べません');
  shell('input', 'tap', item.x, item.y);
}

// Android7の「ダウンロード」一覧にはadbで送ったファイルが出ない。
async function openLegacyDownloads() {
  // 選択のたびに保存場所を隠すと、次回の復元時にOSの選択画面が停止することがある。
  if (await setLegacyStorage(true)) hideAfterTest = true;
  const model = shell('getprop', 'ro.product.model').trim();
  await selectLegacyRoot(text => text === model);
  await openWithKeys(n => n.text === 'Download', 'Download');
}

// Android7と11のファイル選択画面では、adbのタップに反応しない項目がある。
async function openWithKeys(match, label) {
  const selected = await waitForNode(() => {
    const rows = picker();
    const target = rows.find(match);
    if (!target) return false;
    const focus = rows.find(n => n.focused === 'true' && n.class.endsWith('Layout'));
    const direction = controls.directionTo(focus, target);
    if (!direction) return true;
    shell('input', 'keyevent', 'KEYCODE_DPAD_' + direction);
  }, 12);
  assert.ok(selected, '選択できません ' + label);
  shell('input', 'keyevent', 'KEYCODE_ENTER');
}

async function restoreLegacyStorage() {
  if (!hideAfterTest) return;
  // Android7は最後に開いたファイルの保存場所を次回も選ぶ。
  // 「最近」に移動しただけで閉じると、非表示にした場所を復元しようとしてOSが停止する。
  await restart();
  await chooseFile(
    fileURLToPath(new URL('./camera.png', import.meta.url)),
    '画像から読取',
    'バーコード形式    QRコード  ›',
    {fromRecent: true},
  );
  await restart();
  await press('メニュー');
  await press('ファイルから取り込む');
  assert.equal(await setLegacyStorage(false), false, '再選択時に内部ストレージが表示されました');
  shell('input', 'keyevent', 'KEYCODE_BACK');
  await find('ファイルから取り込む');
  await restart();
  hideAfterTest = false;
  console.log('内部ストレージの表示設定を元に戻し、ファイル選択画面を開き直しました');
}

async function chooseFile(path, action, ready, {fromRecent = false} = {}) {
  await withDocument(path, async name => {
    await press('メニュー');
    await press(action);
    // 画像のグリッド表示ではファイル名が読み上げ用の説明に入る。
    const match = n => n.text === name || n['content-desc']?.startsWith(name + ',');
    if (android7) {
      const locate = () => picker().find(match);
      let file;
      if (fromRecent) {
        await selectLegacyRoot(text => /^(Recent|最近.*)$/.test(text));
        await setLegacyStorage(false);
      } else {
        file = await waitForNode(locate, 2);
        if (!file) await openLegacyDownloads();
      }
      // タップするとZIPの中身が開く。長押しでファイル自体を選ぶ。
      file ??= await waitForNode(locate);
      assert.ok(file, '見本のファイルが見つかりません');
      shell('input', 'touchscreen', 'swipe', file.x, file.y, file.x, file.y, 850);
      const open = await waitForNode(() => picker().find(n => /^(open|開く)$/i.test(n.text)));
      assert.ok(open, '見本のファイルを開けません');
      shell('input', 'tap', open.x, open.y);
      await find(ready, 12);
      return;
    }
    let file = await waitForNode(() => {
      const items = picker();
      return items.find(match) || items.find(drawer);
    });
    assert.ok(file, 'ファイル選択画面を開けません');
    if (!match(file)) {
      shell('input', 'tap', file.x, file.y);
      const downloads = await waitForNode(() =>
        picker().find(n => ['Downloads', 'ダウンロード'].includes(n.text)),
      );
      assert.ok(downloads, 'ダウンロードを開けません');
      shell('input', 'tap', downloads.x, downloads.y);
      file = await waitForNode(() => picker().find(match));
    }
    assert.ok(file, '見本のファイルが見つかりません');
    if (sdk <= 30) await openWithKeys(match, name);
    else shell('input', 'tap', file.x, file.y);
    await find(ready, 12);
  });
}

async function checkCsv() {
  await chooseFile(
    fileURLToPath(new URL('./demo.csv', import.meta.url)),
    'ファイルから取り込む',
    'カード8件・グループ3件',
  );
  await press('戻る');
  await press('戻る');
  await find('最初のカードを追加');
  console.log('見本CSVのカード8件とグループ3件を確認し、取り込みをキャンセル');
}

async function checkProtectedZip() {
  await chooseFile(
    fileURLToPath(new URL('./demo-protected.zip', import.meta.url)),
    'ファイルから取り込む',
    'ZIPのパスワードを入力',
  );
  const field = await waitForNode(() => screen().find(n => isInput(n) && n.password === 'true'));
  assert.ok(field, 'パスワード欄が見つかりません');
  await typeInto(field, 'StorySample26');
  await press('開く');
  await find('写真・アイコン3枚', 20);
  await find('カード14件・グループ3件');
  await press('戻る');
  await press('戻る');
  await find('最初のカードを追加');
  console.log('本家のパスワード付きZIPから14件のカード、3グループ、写真3枚を確認');
}

async function checkImageZip() {
  const dir = mkdtempSync(join(tmpdir(), 'catima-image-'));
  const number = '000314159';
  const format = 'バーコード形式    QRコード  ›';
  const {uri} = barcodePng({barcodetype: 'QR_CODE', cardid: number});
  const image = Buffer.from(uri.split(',')[1], 'base64');
  try {
    const path = join(dir, 'code.png');
    writeFileSync(path, image);
    await chooseFile(path, '画像から読取', format);
    await find(number);
    await press('戻る');
    await press('破棄する');
    await press('戻る');
    await find('最初のカードを追加');
    console.log('選択した画像からQRコードを復元');

    const zip = join(dir, 'photo.zip');
    writeFileSync(
      zip,
      zipSync({
        'catima.csv': strToU8('_id,store,cardid\n1,PhotoQR,0001\n'),
        'card_1_front.png': image,
      }),
    );
    await chooseFile(zip, 'ファイルから取り込む', '写真・アイコン1枚');
    await press('取り込む');
    await find('1件のカードを追加しました');
    await type('店名・番号・メモを検索', '0001');
    await find('0001', 5, isInput);
    await find('1件  クリア');
    console.log('取り込み直後の通知が消えても会員番号を最後まで入力');
    await restart();
    await press('PhotoQR');
    await press('編集');
    await press('写真・アイコン');
    await find('表面のプレビュー');
    await press('裏面');
    await find('裏面の写真はありません。');
    assert.ok(!screen().some(n => n['content-desc'] === '表面のプレビュー'));
    await press('表面');
    const preview = await find('表面のプレビュー');
    const openPhoto = await find('表面を表示');
    assert.ok(Math.abs(preview.x - openPhoto.x) <= 1, '写真が表示ボタンの中央からずれています');
    let decoded = false;
    for (let i = 0; i < 8 && !decoded; i++) {
      await wait(400);
      const codes = await decode(adb('exec-out', 'screencap', '-p'));
      decoded = codes.some(c => c.text === number);
    }
    assert.ok(decoded, '表面のプレビューから元の番号を読み取れません');
    console.log('編集画面で裏面から表面へ戻り、プレビューから元の番号を復元');
    await press('この写真からコードを読み取る');
    await find(format);
    await find('0001');
    await find(number);
    await press('戻る');
    await press('破棄する');
    await press('削除');
    await press('削除する');
    await find('最初のカードを追加');
    console.log('ZIPの写真から再起動後にQRコードを読み、会員番号とコードの値を区別');
  } finally {
    rmSync(dir, {recursive: true});
  }
}

async function checkShareFiles() {
  assert.ok(!expoGo, 'ファイル共有の確認にはAPKを使用してください');
  shell('am', 'force-stop', app);
  async function sendFile(path, type, labels) {
    await withDocument(path, async name => {
      let id;
      // Android9以前ではPDFやCSVの表示名が空になる。
      const match = sdk < 29 ? `_data='/storage/emulated/0/Download/${name}'` : `_display_name='${name}'`;
      for (let i = 0; i < 10 && !id; i++) {
        await wait(400);
        const rows = shell(
          `content query --uri content://media/external/file --projection _id --where "${match}"`,
        );
        id = rows.match(/\b_id=(\d+)/)?.[1];
      }
      assert.ok(id, '見本のファイルがメディアに登録されていません');
      const uri = 'content://media/external/file/' + id;
      shell(
        'am',
        'start',
        '-W',
        '-a',
        'android.intent.action.SEND',
        '-t',
        type,
        '--grant-read-uri-permission',
        '-d',
        uri,
        '--eu',
        'android.intent.extra.STREAM',
        uri,
        '-p',
        app,
      );
      for (const label of labels) await find(label, 10);
      await press('戻る');
      await find('最初のカードを追加');
    });
  }
  await sendFile(fileURLToPath(new URL('./demo.pdf', import.meta.url)), 'application/pdf', ['コードを選択']);
  await sendFile(fileURLToPath(new URL('./demo.csv', import.meta.url)), 'text/csv', [
    'カード8件・グループ3件',
  ]);
  const dir = mkdtempSync(join(tmpdir(), 'catima-share-'));
  try {
    const path = join(dir, 'same.png');
    const cardid = '000735';
    const codes = ['QR_CODE', 'CODE_128'].map(barcodetype => {
      const {uri} = barcodePng({barcodetype, cardid});
      return PNG.sync.read(Buffer.from(uri.split(',')[1], 'base64'));
    });
    const width = Math.max(...codes.map(c => c.width)) + 80;
    const height = codes[0].height + codes[1].height + 160;
    const page = new PNG({width, height});
    page.data.fill(255);
    for (const [i, code] of codes.entries()) {
      const x = Math.floor((width - code.width) / 2);
      PNG.bitblt(code, page, 0, 0, code.width, code.height, x, i === 0 ? 40 : codes[0].height + 120);
    }
    writeFileSync(path, PNG.sync.write(page));
    await sendFile(path, 'image/png', ['QRコード\n000735', 'CODE 128\n000735']);
  } finally {
    rmSync(dir, {recursive: true});
  }
  console.log('ファイル共有で起動・PDFの候補・CSVの確認・画像の同じ番号を形式別に選択');
}

async function checkPdf() {
  assert.ok(!expoGo, 'PDFの確認にはAPKを使用してください');
  await chooseFile(fileURLToPath(new URL('./demo.pdf', import.meta.url)), 'PDFから読取', 'コードを選択');
  const choices = screen().filter(n => n['content-desc']?.includes('DEMO-'));
  assert.deepEqual(
    choices.map(n => n['content-desc']),
    ['1ページ / QRコード\nDEMO-001', '2ページ / QRコード\nDEMO-002'],
  );
  shell('input', 'tap', choices[1].x, choices[1].y);
  await find('DEMO-002');
  await press('戻る');
  await press('編集を続ける');
  await find('DEMO-002');
  await press('戻る');
  await press('破棄する');
  await press('戻る');
  await find('最初のカードを追加');
  console.log('複数ページのQRコード・重複除外・下書きの復帰と破棄');
}

async function checkPhotos() {
  assert.ok(!expoGo, 'PNGの照合にはAPKを使用してください');
  const dir = mkdtempSync(join(tmpdir(), 'catima-test-'));
  const path = join(dir, 'photo.zip');
  const data = Buffer.alloc(64 * 64 * 4, 255);
  const png = colorType => PNG.sync.write({width: 64, height: 64, data}, {colorType});
  async function restore(id, photo, expected) {
    const bytes = zipSync({
      'catima.csv': strToU8('_id,store,cardid\n' + id + ',Photocard,0001\n'),
      ['card_' + id + '_front.png']: photo,
    });
    writeFileSync(path, bytes);
    await chooseFile(path, 'ファイルから取り込む', '写真・アイコン1枚');
    await press('取り込む');
    await find(expected);
  }
  try {
    const gray = png(0);
    const rgb = png(2);
    assert.notDeepEqual(gray, rgb);
    await restore(1, gray, '1件のカードを追加しました');
    await restart();
    await restore(7, rgb, '追加0件、登録済み1件');
    data[0] = 0;
    await restore(1, png(2), '1件のカードを追加しました');
    await find('2件');
    for (let i = 0; i < 2; i++) {
      await press('Photocard');
      await find('表面');
      await press('削除');
      await press('削除する');
    }
    await find('最初のカードを追加');
    console.log('再圧縮したPNGを同一と判定し、1画素違う写真は両方を保存');
  } finally {
    rmSync(dir, {recursive: true});
  }
}

async function checkCodes() {
  assert.ok(!expoGo, '画像のオフライン読取にはAPKを使用してください');
  const dir = mkdtempSync(join(tmpdir(), 'catima-codes-'));
  try {
    for (const [barcodetype, cardid, number] of [
      ['CODABAR', 'B001234D', '001234'],
      ['ITF', '02', '02'],
    ]) {
      const path = join(dir, 'barcode.png');
      const {uri} = barcodePng({barcodetype, cardid});
      writeFileSync(path, Buffer.from(uri.split(',')[1], 'base64'));
      await chooseFile(path, '画像から読取', 'バーコード形式    ' + barcodetype + '  ›');
      await find(number);
      if (cardid !== number) await find(cardid);
      await press('戻る');
      await press('破棄する');
      await press('戻る');
      await find('最初のカードを追加');
    }
    console.log('画像からCodabarの両端を含む値と会員番号、2桁ITFを復元');
  } finally {
    rmSync(dir, {recursive: true});
  }
}

// 同じ12枚を含む24枚のZIPで、照合・保存・再起動後の読取を確認する。
// 同じ写真を別のカードにも付け、ZIP内の画像が合計64MBを超えたときの分割を試す。
async function checkLargeBackup() {
  const dir = mkdtempSync(join(tmpdir(), 'catima-large-'));
  const files = {};
  let csv = '_id,store,cardid,barcodetype,barcodeencoding\n';
  try {
    for (let id = 1; id <= 24; id++) {
      const width = 1024;
      const height = 768;
      const data = randomBytes(width * height * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = 255;
      const bytes = PNG.sync.write({width, height, data}, {colorType: 2, deflateLevel: 1, filterType: 0});
      files['card_' + id + '_front.png'] = [bytes, {level: 0}];
      csv += id + ',Photo' + String(id).padStart(2, '0') + ',00000' + id + ',QR_CODE,UTF-8\n';
      if (id !== 12 && id !== 24) continue;
      const path = join(dir, 'photos.zip');
      const zip = zipSync({...files, 'catima.csv': strToU8(csv)});
      writeFileSync(path, zip);
      const start = Date.now();
      await chooseFile(path, 'ファイルから取り込む', '写真・アイコン' + id + '枚');
      await press('取り込む');
      await find(id === 12 ? '12件のカードを追加しました' : '追加12件、登録済み12件', 26);
      console.log('選択から保存まで', zip.length, 'バイト', Date.now() - start, 'ms');
      await restart();
      await find(id + '件');
      await press('Photo01');
      await press('表面');
      await find('カードの写真');
      await press('閉じる');
      await press('戻る');
    }
    console.log('写真24枚を復元し、再起動後の写真表示を確認');
    const extra = {};
    let more = '_id,store,cardid,barcodetype,barcodeencoding\n';
    for (let i = 1; i <= 12; i++) {
      const id = i + 24;
      extra['card_' + id + '_front.png'] = files['card_' + i + '_front.png'];
      more += id + ',Photo' + id + ',00000' + id + ',QR_CODE,UTF-8\n';
    }
    const path = join(dir, 'more.zip');
    writeFileSync(path, zipSync({...extra, 'catima.csv': strToU8(more)}));
    await chooseFile(path, 'ファイルから取り込む', '写真・アイコン12枚');
    await press('取り込む');
    await find('36件', 26);
    await press('メニュー');
    await press('ZIPを保存');
    await find('ZIPを2個に分けて保存');
    await press('キャンセル');
    await press('戻る');
    await find('36件');
    await type('店名・番号・メモを検索', 'Photo36');
    await press('Photo36');
    await press('表面');
    await find('カードの写真');
    await press('閉じる');
    await press('戻る');
    await press('1件  クリア');
    await find('36件');
    console.log('分割保存をキャンセルし、36件の保持と検索後の写真表示を確認');
  } finally {
    rmSync(dir, {recursive: true});
  }
}

async function checkFormats() {
  const dir = mkdtempSync(join(tmpdir(), 'catima-formats-'));
  try {
    const rows = examples.map(({type, value}, i) =>
      [i + 1, 'Format' + String(i + 1).padStart(2, '0'), value, type, 'UTF-8'].join(','),
    );
    const path = join(dir, 'codes.csv');
    writeFileSync(path, ['_id,store,cardid,barcodetype,barcodeencoding', ...rows].join('\n'));
    await chooseFile(path, 'ファイルから取り込む', 'カード' + examples.length + '件・グループ0件');
    await press('取り込む');
    for (const [i, {type, text, format}] of examples.entries()) {
      await press('Format' + String(i + 1).padStart(2, '0'));
      const name = type === 'QR_CODE' ? 'QRコード' : type.replace('_', ' ');
      await press(name + ' を表示');
      await find('閉じる');
      const codes = await decode(adb('exec-out', 'screencap', '-p'));
      assert.ok(
        codes.some(c => c.format.toUpperCase() === format && c.text === text),
        name + 'を提示画面から読み取れません',
      );
      console.log(name, 'の画面から番号を復元');
      await press('閉じる');
      await press('削除');
      await press('削除する');
    }
    await find('最初のカードを追加');
  } finally {
    rmSync(dir, {recursive: true});
  }
}

async function checkShare() {
  assert.ok(!expoGo, 'Androidの共有先の確認にはAPKを使用してください');
  const expiry = '2031-07-10';
  const expiryMs = Date.parse(expiry + 'T12:34:56.789Z');
  const link = shareUrl({
    store: 'Shared',
    cardid: '00001234',
    barcodetype: 'QR_CODE',
    expiry,
    expiry_ms: expiryMs,
  });
  async function send() {
    shell(
      'am',
      'start',
      '-W',
      '-a',
      'android.intent.action.SEND',
      '-t',
      'text/plain',
      '--es',
      'android.intent.extra.TEXT',
      link,
      '-p',
      app,
    );
    await find('取り込み内容', 10);
    await find('Shared');
  }
  await press('＋ カードを追加');
  await type('店名', 'Draft');
  await send();
  await press('戻る');
  await find('Draft');
  await press('戻る');
  await press('破棄する');
  await find('最初のカードを追加');
  shell('am', 'force-stop', app);
  await send();
  await press('取り込む');
  await press('Shared');
  await find('00001234');
  await press('共有');
  await press('QRコードで渡す');
  await find('カード共有用QRコード');
  const [shared] = await decode(adb('exec-out', 'screencap', '-p'));
  assert.equal(parseShareUrl(shared.text).expiry_ms, expiryMs);
  await press('閉じる');
  await press('戻る');
  await press('削除');
  await press('削除する');
  await find('最初のカードを追加');
  console.log('Androidの共有から起動・下書きの復帰・取り込み・再共有した期限のミリ秒を確認');
}

async function bothOrientations(check) {
  const control = controls.rotationControl(sdk, shell);
  try {
    for (const rotation of [1, 0]) {
      control.lock(rotation);
      await wait(1300);
      await check(rotation === 1);
    }
  } finally {
    control.restore();
    await wait(800);
  }
}

async function checkHomeRotation() {
  const {x, y} = await find('店名・番号・メモを検索', 8, isInput);
  shell('input', 'tap', x, y);
  const focused = n => isInput(n) && n.focused === 'true';
  assert.ok(await waitForNode(() => screen().find(focused)), '検索欄を選択できません');
  shell('input', 'text', 'Bo');
  await find('Bo', 8, focused);
  await bothOrientations(async landscape => {
    const search = await find(landscape ? 'Bo' : 'Book', 8, focused);
    const card = await find('★ Bookshop');
    assert.ok(landscape ? card.x > search.x : card.y > search.y, '回転後に一覧が見えません');
    if (landscape) {
      shell('input', 'text', 'ok');
      await find('Book', 8, focused);
    }
  });
  if (/mInputShown=true/.test(shell('dumpsys', 'input_method'))) {
    shell('input', 'keyevent', 'KEYCODE_BACK');
  }
  await press('1件  クリア');
  await find('店名・番号・メモを検索', 8, isInput);
  console.log('横向きに変えて検索語を追記し、縦向きに戻してクリア');
}

async function checkRotation(id) {
  await bothOrientations(async landscape => {
    await find(id);
    await find('閉じる');
    const png = adb('exec-out', 'screencap', '-p');
    assert.equal(png.readUInt32BE(16) > png.readUInt32BE(20), landscape);
    const codes = await decode(png);
    assert.ok(
      codes.some(code => code.text === id),
      '画面を回転するとコードを読み取れません',
    );
  });
  console.log('横向きと縦向きで番号を表示し、両方からQRコードを復元');
}

async function checkCameraRotation(id) {
  await bothOrientations(async landscape => {
    if (landscape) await press('スキャン');
    await find(id, 20, isInput);
    const png = adb('exec-out', 'screencap', '-p');
    assert.equal(png.readUInt32BE(16) > png.readUInt32BE(20), landscape);
  });
  await find('バーコード形式    QRコード  ›');
  await press('戻る');
  await press('破棄する');
  await find('最初のカードを追加');
  console.log('横向きでスキャンした番号とQR形式を縦向きでも保持');
}

async function checkMemo(memo) {
  const note = await find(memo);
  if (sdk >= 36) {
    const [left, top, , bottom] = note.bounds.match(/-?\d+/g).map(Number);
    // 空行を含む3行分の高さから、1行目のBooksを長押しする位置を決める。
    const x = left + Math.round((bottom - top) * 0.4);
    const y = top + Math.round((bottom - top) * 0.24);
    shell('input', 'swipe', x, y, x, y, 950);
    await wait(650);
    shell('input', 'keyevent', 'KEYCODE_COPY');
    await wait(650);
  }
  await press('編集');
  const editor = await find(memo, 5, isInput);
  if (sdk < 36) {
    await press('戻る');
    return;
  }
  shell('input', 'tap', editor.x, editor.y);
  await find(memo, 5, n => isInput(n) && n.focused === 'true');
  shell('input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_MOVE_END');
  shell('input', 'keyevent', 'KEYCODE_PASTE');
  await find(memo + 'Books', 5, isInput);
  if (/mInputShown=true/.test(shell('dumpsys', 'input_method'))) shell('input', 'keyevent', 'KEYCODE_BACK');
  await press('戻る');
  await press('破棄する');
  await find(memo);
  console.log('会員証のメモからBooksをコピーして貼り付け、変更を破棄した後も元の空行を維持');
}

async function checkKeyboard() {
  const memo = 'Books\n\nFriday';
  async function enterFields(entries) {
    const first = await find(entries[0][0], 5, isInput);
    shell('input', 'tap', first.x, first.y);
    for (const [label, value] of entries) {
      const focused = n => isInput(n) && n.focused === 'true';
      await find(label, 6, focused);
      console.log('入力先を確認', label);
      for (const [i, line] of value.split('\n').entries()) {
        if (i) shell('input', 'keyevent', 'KEYCODE_ENTER');
        if (line) shell('input', 'text', line);
      }
      if (value) await find(value, 6, focused);
      if (label !== 'メモ') shell('input', 'keyevent', 'KEYCODE_ENTER');
    }
  }
  await press('最初のカードを追加');
  await enterFields([
    ['店名', 'Library'], ['会員番号', '000314159'], ['バーコードの値', ''], ['メモ', memo],
  ]);
  if (/mInputShown=true/.test(shell('dumpsys', 'input_method'))) shell('input', 'keyevent', 'KEYCODE_BACK');
  await press('残高・期限・グループ');
  await enterFields([
    ['残高', '28'], ['通貨コード', 'JPY'], ['有効開始日', '2028-02-29'],
    ['有効期限', '2029-02-28'], ['新しいグループ', 'Reading'],
  ]);
  await find('✓ Reading');
  await find('2028-02-29', 5, isInput);
  await find('2029-02-28', 5, isInput);
  await press('カード');
  await find('000314159', 5, isInput);
  await press('保存');
  await find('28 JPY');
  await restart();
  await press('Library');
  await checkMemo(memo);
  await press('削除');
  await press('削除する');
  await find('最初のカードを追加');
  console.log('決定キーで入力欄を移動し、2つの日付とグループを追加。再起動後の編集で空行を含むメモを確認');
}

async function checkCard() {
  const id = '000314159';
  if (camera) {
    if (process.argv.includes('--rotate')) await checkCameraRotation(id);
    await press('スキャン');
    await find('バーコード形式    QRコード  ›', 20);
    await find(id);
    console.log('仮想カメラからQRコードと先頭の0を含む会員番号を読取');
  } else {
    await press('最初のカードを追加');
  }
  await type('店名', 'Bookshop');
  if (!camera) {
    await type('会員番号', id);
    await press('バーコード形式    なし  ›');
    await press('QRコード');
  }
  await press('保存');
  await find(id);
  await press('お気に入りに追加');
  await find('お気に入りから外す');
  await press('残高を変更');
  await type('増減する金額・ポイント', '125');
  await press('加算する');
  await find('125 pt');
  console.log('カード登録・お気に入り・残高の加算');
  await restart();
  if (process.argv.includes('--rotate')) await checkHomeRotation();
  await press('★ Bookshop');
  await find('125 pt');
  await press('QRコード を表示');
  await find('閉じる');
  const codes = await decode(adb('exec-out', 'screencap', '-p'));
  assert.ok(
    codes.some(c => c.text === id),
    '画面から元の番号を読み取れません',
  );
  console.log('再起動・画面のQRコードから番号を復元');
  if (process.argv.includes('--rotate')) await checkRotation(id);
  await press('閉じる');
  await press('共有');
  await press('QRコードで渡す');
  await find('カード共有用QRコード');
  const [shared] = await decode(adb('exec-out', 'screencap', '-p'));
  assert.equal(parseShareUrl(shared.text).cardid, id);
  assert.doesNotMatch(shared.text, /balance/);
  await press('閉じる');
  await press('戻る');
  console.log('共有用QRコードの読み戻し・残高の除外');
  await press('アーカイブ');
  await press('保管');
  await press('★ Bookshop');
  await press('削除');
  await press('削除する');
  await restart();
  await find('最初のカードを追加');
  console.log('アーカイブ・削除・再起動後の確認');
}

// 空のエミュレーターでのみ動かす。Expo Goの初回はMetroでの変換も待つ。
try {
  await find('最初のカードを追加', expoGo ? 32 : 10);
  if (process.argv.includes('--share')) await checkShare();
  if (process.argv.includes('--files')) {
    await checkCsv();
    await checkImageZip();
    if (!expoGo) {
      await checkProtectedZip();
      await checkShareFiles();
    }
  }
  if (process.argv.includes('--photos')) await checkPhotos();
  if (process.argv.includes('--codes')) await checkCodes();
  if (process.argv.includes('--pdf')) await checkPdf();
  if (process.argv.includes('--formats')) await checkFormats();
  if (process.argv.includes('--keyboard')) await checkKeyboard();
  await checkCard();
  if (process.argv.includes('--large')) await checkLargeBackup();
} finally {
  await restoreLegacyStorage();
}
