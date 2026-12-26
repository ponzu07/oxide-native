'use strict';

const {copyFileSync} = require('node:fs');
const {buildLibrary} = require('./cargo');

const [abi, destination] = process.argv.slice(2);
const target = {
  'arm64-v8a': 'aarch64-linux-android',
  x86_64: 'x86_64-linux-android',
}[abi];
if (!target) throw new Error(`Unsupported Android ABI: ${abi}`);

copyFileSync(buildLibrary(target, 'staticlib'), destination);
