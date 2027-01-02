import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {checkPublished} from './check-published.mjs';

const npm = 'https://registry.npmjs.org/oxide-native/latest';
const tgz = 'https://registry.npmjs.org/oxide-native/-/oxide-native-1.2.3.tgz';
const index = 'https://index.crates.io/ox/id/oxide-native';
const crate = 'https://static.crates.io/crates/oxide-native/oxide-native-1.2.3.crate';
const name = 'oxide-native';
const dist = {tarball: tgz, integrity: 'sha512-' + createHash('sha512').update('npm').digest('base64')};
const entry = {name, vers: '1.2.3', yanked: false, cksum: createHash('sha256').update('rust').digest('hex')};

function check(changes = {}) {
  const data = {
    [npm]: JSON.stringify({name, version: '1.2.3', dist}),
    [tgz]: 'npm',
    [index]: [JSON.stringify({...entry, vers: '1.2.2'}), JSON.stringify(entry), ''].join('\n'),
    [crate]: 'rust',
    ...changes,
  };
  return checkPublished('1.2.3', async (url, options) => {
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(Object.hasOwn(data, url));
    if (data[url] instanceof Error) throw data[url];
    return data[url] === null ? new Response(null, {status: 404}) : new Response(data[url]);
  });
}

test('npmの既定版とCargoの指定版で両方の配布ファイルを照合する', async () => {
  assert.deepEqual((await check()).map(r => r.status), ['fulfilled', 'fulfilled']);
});

test('npmの反映待ちでもcrates.ioの結果を取得できる', async () => {
  const [js, rust] = await check({[npm]: JSON.stringify({name, version: '1.2.2', dist})});
  assert.match(js.reason.message, /既定の版は1\.2\.2/);
  assert.equal(rust.status, 'fulfilled');
});

test('インデックスにない版と取り下げた版を区別せず新規導入の対象から外す', async () => {
  for (const record of [{...entry, vers: '1.2.2'}, {...entry, yanked: true}]) {
    const [js, rust] = await check({[index]: JSON.stringify(record)});
    assert.equal(js.status, 'fulfilled');
    assert.match(rust.reason.message, /新規に導入できません/);
  }
});

test('配布ファイルが見つからない場合と通信失敗を別々に報告する', async () => {
  const [js, rust] = await check({[tgz]: null, [crate]: new Error('通信失敗')});
  assert.match(js.reason.message, /tgz HTTP 404/);
  assert.equal(rust.reason.message, '通信失敗');
});

test('配布ファイルが登録内容と異なるときは取得できても成功にしない', async () => {
  const results = await check({[tgz]: '旧版', [crate]: '旧版'});
  for (const result of results) assert.match(result.reason.message, /内容が一致しません/);
});

test('配布確認コマンドを直接実行すると両方の取得失敗を報告して異常終了する', () => {
  const script = fileURLToPath(new URL('./check-published.mjs', import.meta.url));
  const offline = 'globalThis.fetch = async () => new Response(null, {status: 404})';
  const result = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(offline), script,
  ], {encoding: 'utf8', timeout: 10000});
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /npm v[\d.]+を確認できません。.* HTTP 404/);
  assert.match(result.stderr, /crates\.io v[\d.]+を確認できません。.* HTTP 404/);
});
