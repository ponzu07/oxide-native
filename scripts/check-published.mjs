import {createHash} from 'node:crypto';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const npm = 'https://registry.npmjs.org/oxide-native';
const crates = 'https://static.crates.io/crates/oxide-native';
const index = 'https://index.crates.io/ox/id/oxide-native';

export async function checkPublished(version, request = fetch) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('安定版の番号を指定してください');

  async function get(url) {
    const response = await request(url, {cache: 'no-store', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
    return response;
  }

  async function checkNpm() {
    const info = await (await get(`${npm}/latest`)).json();
    if (info.name !== 'oxide-native' || info.version !== version) {
      throw new Error(`既定の版は${info.version}です`);
    }
    const url = `${npm}/-/oxide-native-${version}.tgz`;
    if (info.dist.tarball !== url) throw new Error('配布ファイルのURLが一致しません');
    const bytes = await (await get(url)).arrayBuffer();
    const hash = createHash('sha512').update(Buffer.from(bytes)).digest('base64');
    if (info.dist.integrity !== `sha512-${hash}`) throw new Error('配布ファイルの内容が一致しません');
  }

  async function checkCrate() {
    const lines = await (await get(index)).text();
    const info = lines.trim().split('\n').map(line => JSON.parse(line))
      .find(entry => entry.name === 'oxide-native' && entry.vers === version);
    if (!info || info.yanked !== false) throw new Error('指定した版を新規に導入できません');
    const bytes = await (await get(`${crates}/oxide-native-${version}.crate`)).arrayBuffer();
    const hash = createHash('sha256').update(Buffer.from(bytes)).digest('hex');
    if (info.cksum !== hash) throw new Error('配布ファイルの内容が一致しません');
  }

  return Promise.allSettled([checkNpm(), checkCrate()]);
}

const script = process.argv[1];
if (script && existsSync(script) && realpathSync(script) === fileURLToPath(import.meta.url)) {
  const file = new URL('../packages/oxide-native/package.json', import.meta.url);
  const {version} = JSON.parse(readFileSync(file, 'utf8'));
  const checks = await checkPublished(version);
  for (const [i, result] of checks.entries()) {
    const name = ['npm', 'crates.io'][i];
    if (result.status === 'fulfilled') {
      console.log(`${name} v${version}の配布ファイルを確認しました`);
    } else {
      console.error(`${name} v${version}を確認できません。${result.reason.message}`);
      process.exitCode = 1;
    }
  }
}
