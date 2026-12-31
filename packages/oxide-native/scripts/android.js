'use strict';

const {copyFileSync} = require('node:fs');
const {buildLibrary} = require('./cargo');

const rustTargets = {
  'arm64-v8a': 'aarch64-linux-android',
  x86_64: 'x86_64-linux-android',
};

if (require.main === module) {
  const [abi, destination] = process.argv.slice(2);
  if (!Object.hasOwn(rustTargets, abi)) throw new Error(`Unsupported Android ABI: ${abi}`);
  copyFileSync(buildLibrary(rustTargets[abi], 'staticlib'), destination);
}

module.exports = {rustTargets};
