'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {version} = require('../package.json');

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'oxide テスト '));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const run = (...args) => spawnSync(process.execPath, [require.resolve('../scripts/cli'), 'init', ...args], {
    cwd: root, encoding: 'utf8', env: {...process.env, PATH: ''},
  });
  const read = file => readFileSync(join(root, file), 'utf8');
  return {root, run, read};
}

test('依存先をインストールせずに両OSのアプリを作り、npmとRustの版を揃える', t => {
  const {root, run, read} = sandbox(t);
  const result = run('新規/My App');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /npm install/);
  const base = '新規/My App/';
  const pkg = JSON.parse(read(base + 'package.json'));
  const {expo} = JSON.parse(read(base + 'app.json'));
  assert.equal(pkg.name, 'my-app');
  assert.equal(pkg.private, true);
  assert.equal(pkg.dependencies['oxide-native'], version);
  assert.equal(pkg.scripts.start, 'oxide-native start');
  assert.equal(pkg.scripts.test, 'cargo test --lib');
  assert.match(result.stdout, /npm test/);
  assert.match(read(base + pkg.main), /register\(__DEV__/);
  assert.equal(expo.slug, 'my-app');
  assert.equal(expo.name, 'My App');
  assert.deepEqual(expo.plugins, ['oxide-native']);
  assert.match(expo.android.package, /^com\.example\.[a-z][a-z0-9]*$/);
  assert.equal(expo.ios.bundleIdentifier, expo.android.package);
  const manifest = read(base + 'Cargo.toml');
  assert.ok(manifest.includes('oxide-native = "=' + version + '"'));
  assert.match(manifest, /crate-type = \["cdylib", "staticlib"\]/);
  assert.match(read(base + 'src/lib.rs'), /oxide_native::app!/);
  assert.match(read(base + '.gitignore'), /generated\//);
  assert.deepEqual(readdirSync(join(root, base)).sort(),
    ['.gitignore', 'Cargo.toml', 'app.json', 'index.js', 'package.json', 'src']);
});

test('フォームとカウンターを作成し、ひな形の指定が違う場合は何も作らない', t => {
  const {root, run, read} = sandbox(t);
  for (const name of ['unknown', '../form', '']) {
    const result = run('app', '--template', name);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--template form/);
    assert.deepEqual(readdirSync(root), []);
  }
  assert.equal(run('cards', '--template', 'form').status, 0);
  assert.match(read('cards/src/lib.rs'), /focus_next\(\)/);
  assert.match(read('cards/src/lib.rs'), /on_submit\(Msg::Preview\)/);
  assert.equal(run('example', '--template', 'counter').status, 0);
  assert.equal(run('standard').status, 0);
  assert.equal(read('example/src/lib.rs'), read('standard/src/lib.rs'));
  for (const dir of ['example', 'cards']) {
    assert.ok(!JSON.parse(read(dir + '/package.json')).dependencies['expo-sqlite']);
  }
});

test('メモのひな形では端末に本文を保存し、別のアプリと保存先を分ける', t => {
  const {run, read} = sandbox(t);
  for (const dir of ['本棚', '予定']) {
    const result = run(dir, '--template', 'notes');
    assert.equal(result.status, 0, result.stderr);
    const {dependencies} = JSON.parse(read(dir + '/package.json'));
    assert.match(dependencies['expo-sqlite'], /^58\./);
    assert.match(read(dir + '/src/lib.rs'), /text_area\(/);
    const entry = read(dir + '/index.js');
    assert.match(entry, /expo-sqlite\/kv-store/);
    assert.match(entry, /saveOnEdit: true/);
    assert.ok(entry.includes(JSON.parse(read(dir + '/app.json')).expo.slug));
  }
  assert.notEqual(read('本棚/index.js'), read('予定/index.js'));
});

test('ToDoのひな形では確定したタスクを保存し、メモや別のToDoと保存先を分ける', t => {
  const {run, read} = sandbox(t);
  const keys = new Set();
  for (const [name, kind, id] of [
    ['家', 'todo', 'jp.example.tasks'], ['読書', 'todo'], ['メモ', 'notes', 'jp.example.tasks'],
  ]) {
    const result = run(name, '--template', kind, ...(id ? ['--app-id', id] : []));
    assert.equal(result.status, 0, result.stderr);
    const pkg = JSON.parse(read(name + '/package.json'));
    assert.equal(pkg.dependencies['oxide-native'], version);
    assert.ok(pkg.dependencies['expo-sqlite']);
    const entry = read(name + '/index.js');
    const key = entry.match(/const key = '([^']+)'/)[1];
    assert.ok(!keys.has(key));
    keys.add(key);
    if (kind === 'todo') {
      assert.match(key, /\.tasks\.v1$/);
      assert.match(entry, /expo-sqlite\/kv-store/);
      assert.ok(!entry.includes('__APP_KEY__'));
      assert.doesNotMatch(entry, /saveOnEdit: true/);
      assert.match(read(name + '/src/lib.rs'), /auto_focus\(editing\)/);
    }
  }
  assert.ok(keys.has('jp.example.tasks.tasks.v1'));
});

test('空のディレクトリに作成し、同じ場所での再実行は既存のファイルを残す', t => {
  const {root, run, read} = sandbox(t);
  assert.equal(run('.').status, 0);
  writeFileSync(join(root, 'src/lib.rs'), '編集中');
  const retry = run('.');
  assert.equal(retry.status, 1);
  assert.match(retry.stderr, /empty/);
  assert.equal(read('src/lib.rs'), '編集中');
});

test('日本語のアプリ名を保ち、英数字だけでは区別できないアプリも別々にインストールできる', t => {
  const {run, read} = sandbox(t);
  const identifiers = new Set();
  const slugs = new Set();
  for (const name of ['図書館📚', '書店', '図書館2', '書店2', 'my-app', 'myapp']) {
    assert.equal(run(name).status, 0);
    const {expo} = JSON.parse(read(name + '/app.json'));
    assert.equal(expo.name, name);
    assert.match(expo.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.equal(expo.android.package, expo.ios.bundleIdentifier);
    assert.ok(!identifiers.has(expo.android.package));
    assert.ok(!slugs.has(expo.slug));
    identifiers.add(expo.android.package);
    slugs.add(expo.slug);
  }
});

test('引数の間違い、ファイル、隠しファイルがあるディレクトリには書き込まない', t => {
  const {root, run, read} = sandbox(t);
  mkdirSync(join(root, 'used'));
  writeFileSync(join(root, 'used/.env'), 'keep');
  for (const args of [[], ['--typo'], ['app', 'extra'], ['used'], ['used/.env']]) {
    const result = run(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.doesNotMatch(result.stderr, /at Object\./);
  }
  assert.deepEqual(readdirSync(root), ['used']);
  assert.deepEqual(readdirSync(join(root, 'used')), ['.env']);
  assert.equal(read('used/.env'), 'keep');
});

test('出力先のシンボリックリンクをたどらない', t => {
  const {root, run} = sandbox(t);
  const shared = join(root, 'shared');
  mkdirSync(shared);
  symlinkSync(shared, join(root, 'alias'), 'junction');
  assert.equal(run('alias').status, 1);
  assert.deepEqual(readdirSync(shared), []);
});

test('同じ名前のメモを別の識別子で作ると、両OSの識別子と保存先が分かれる', t => {
  const {run, read} = sandbox(t);
  const a = run('仕事/メモ', '--app-id', 'jp.example.work1', '--template', 'notes');
  const b = run('家/メモ', '--template', 'notes', '--app-id', 'jp.example.home');
  for (const [dir, id, result] of [['仕事', 'jp.example.work1', a], ['家', 'jp.example.home', b]]) {
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /replace .* in app\.json/);
    const {expo} = JSON.parse(read(dir + '/メモ/app.json'));
    assert.equal(expo.name, 'メモ');
    assert.equal(expo.android.package, id);
    assert.equal(expo.ios.bundleIdentifier, id);
    assert.ok(read(dir + '/メモ/index.js').includes("'" + id + ".note.v1'"));
  }
  assert.equal(run('Counter', '--app-id', 'app.Demo2').status, 0);
  assert.equal(JSON.parse(read('Counter/app.json')).expo.android.package, 'app.Demo2');
});

test('両OSで使えない識別子や重複した指定ではファイルを作らない', t => {
  const {root, run} = sandbox(t);
  for (const id of ['', 'app', '.jp.app', 'jp..app', 'jp.app.', 'jp.2app', 'jp.a_b', 'jp.a-b',
    'jp.本', 'jp.example app', 'jp.example\n', 'jp.class', 'jp.when.memo', 'jp.null']) {
    const result = run('invalid', '--app-id', id);
    assert.equal(result.status, 1, id);
    assert.match(result.stderr, /--app-id/);
  }
  for (const args of [
    ['--app-id'], ['--app-id', 'jp.app', '--app-id', 'org.demo'],
    ['--template', 'notes', '--template', 'form'], ['--app-id', 'jp.app', '--typo', 'form'],
  ]) {
    assert.equal(run('invalid', ...args).status, 1);
  }
  assert.deepEqual(readdirSync(root), []);
});

test('Androidの識別子は223文字まで作成し、上限を超えた場合は作成前に知らせる', t => {
  const {root, run, read} = sandbox(t);
  const id = 'jp.example.'.padEnd(223, 'a');
  const valid = run('notes', '--app-id', id);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(JSON.parse(read('notes/app.json')).expo.android.package, id);

  const invalid = run('invalid', '--app-id', id + 'a');
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /--app-id.*223/);
  assert.deepEqual(readdirSync(root), ['notes']);
});

test('表示名を指定してもアプリID、保存先、ビルド用の名前はディレクトリから決まる', t => {
  const {run, read} = sandbox(t);
  const name = '図書館 / お気に入り📚';
  for (const [folder, options] of [['work', []], ['personal', ['--name', name]]]) {
    const result = run(folder + '/reader', '--template', 'notes', ...options);
    assert.equal(result.status, 0, result.stderr);
  }
  const before = JSON.parse(read('work/reader/app.json'));
  assert.equal(before.expo.name, 'reader');
  before.expo.name = name;
  assert.deepEqual(JSON.parse(read('personal/reader/app.json')), before);
  for (const f of ['Cargo.toml', 'package.json', 'index.js', 'src/lib.rs']) {
    assert.equal(read('personal/reader/' + f), read('work/reader/' + f));
  }
  const todo = run('tasks', '--name', name, '--app-id', 'jp.example.tasks', '--template', 'todo');
  assert.equal(todo.status, 0, todo.stderr);
  const {expo} = JSON.parse(read('tasks/app.json'));
  assert.equal(expo.name, name);
  assert.equal(expo.android.package, 'jp.example.tasks');
  assert.equal(expo.ios.bundleIdentifier, 'jp.example.tasks');
  assert.match(read('tasks/index.js'), /jp\.example\.tasks\./);
});

test('空の表示名、複数行、重複した指定は作成前に知らせる', t => {
  const {root, run} = sandbox(t);
  for (const args of [[], [''], ['   '], ['\u3000'], ['a\nb'], ['a\rb'], ['A\tB'], ['a', '--name', 'b']]) {
    const result = run('invalid', '--name', ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--name/);
    assert.deepEqual(readdirSync(root), []);
  }
  assert.match(run('--help').stdout, /--name/);
});

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

test('アイコンをアプリ内にコピーし、元画像を移動しても同じファイルを参照する', t => {
  const {root, run, read} = sandbox(t);
  const file = '本の 表紙📚.png';
  writeFileSync(join(root, file), pixel);
  const result = run('本棚', '--name', '読書', '--icon', file, '--template', 'notes', '--app-id', 'jp.example.books');
  assert.equal(result.status, 0, result.stderr);
  const {expo} = JSON.parse(read('本棚/app.json'));
  assert.equal(expo.name, '読書');
  assert.equal(expo.android.package, 'jp.example.books');
  assert.equal(expo.ios.bundleIdentifier, 'jp.example.books');
  assert.match(read('本棚/index.js'), /jp\.example\.books/);
  assert.equal(expo.icon, './assets/icon.png');
  assert.deepEqual(readFileSync(join(root, file)), pixel);
  rmSync(join(root, file));
  assert.deepEqual(readFileSync(join(root, '本棚', expo.icon)), pixel);
  assert.match(run('--help').stdout, /--icon/);
});

test('読めない画像や正方形でないPNG、アイコンの重複指定では何も作成しない', t => {
  const {root, run} = sandbox(t);
  const broken = Buffer.from(pixel);
  broken[44] ^= 1;
  const rectangle = Buffer.from(pixel);
  rectangle.writeUInt32BE(2, 20);
  rectangle.writeUInt32BE(require('node:zlib').crc32(rectangle.subarray(12, 29)), 29);
  const file = join(root, 'test.png');
  for (const data of [Buffer.from('wrong'), rectangle, pixel.subarray(0, -1), broken]) {
    writeFileSync(file, data);
    const result = run('app', '--icon', file);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--icon/);
    assert.deepEqual(readdirSync(root), ['test.png']);
  }
  writeFileSync(file, pixel);
  for (const args of [[], [''], ['missing'], ['.'], [file, '--icon', file]]) {
    const result = run('app', '--icon', ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--icon/);
    assert.deepEqual(readdirSync(root), ['test.png']);
  }
});
