import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {basename, join} from 'node:path';

// 自動撮影や診断用の添付ファイルは公開せず、テストが指定した画面だけを取り出す。
const [source, destination, example] = process.argv.slice(2);
const tests = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
const images = new Map();
for (const {attachments} of tests) {
  for (const {suggestedHumanReadableName: name, exportedFileName: file} of attachments ?? []) {
    const match = /^(oxide-\d+)(?:_|\.|$)/.exec(name);
    if (!match) continue;
    if (!file || basename(file) !== file) throw new Error('Invalid screenshot file');
    images.set(match[1], file);
  }
}
if (!images.size) throw new Error('No sample screenshots in the iOS test results');
mkdirSync(destination, {recursive: true});
for (const [name, file] of images) {
  copyFileSync(join(source, file), join(destination, name + '.png'));
}

if (example === 'catima') {
  // 提示画面でバーコードの画像が欠けると、番号のラベルだけでは検出できない。
  const {decode} = await import('../../apps/catima/test/decode.js');
  const file = images.get('oxide-1');
  assert.ok(file, 'Missing Catima presentation screenshot');
  const codes = await decode(readFileSync(join(source, file)));
  assert.deepEqual(codes.map(({format, text}) => [format, text]), [['QRCode', '000314159']]);
  console.log('iPhoneの提示画面から会員番号9桁を復元');
}
