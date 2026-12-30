import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {basename, join} from 'node:path';

// 自動撮影や診断用の添付ファイルは公開せず、テストが指定した画面だけを取り出す。
const [source, destination] = process.argv.slice(2);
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
