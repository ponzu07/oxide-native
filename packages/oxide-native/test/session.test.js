'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createSession} = require('../src/session');

function setup(json = '[]') {
  const errors = [];
  const writes = [];
  const storage = {
    read: () => json,
    write: value => writes.push(value),
    onError: (action, error) => errors.push([action, error]),
  };
  const app = {
    start: () => [1],
    load: () => [1],
    save: () => new Uint8Array([1]),
    restore: () => [1],
    store: () => json,
    change: () => [],
    event: () => [],
  };
  const session = createSession(app, storage, () => {});
  return {app, session, storage, errors, writes};
}

test('再読み込みで保存形式が変わっても、保存対象が変わるまで書き出さない', () => {
  const {app, session, writes} = setup();
  session.start();
  let json = '{"items":[]}';
  session.replace({...app, store: () => json});
  session.dispatch(1, 4, '下書き');
  assert.deepEqual(writes, []);
  json = '{"items":["洗濯"]}';
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, [json]);
});

test('JSONの作成に失敗したら一度だけ通知し、復旧後は保存を再開する', () => {
  const {app, session, writes, errors} = setup();
  session.start();
  app.store = () => '';
  session.dispatch(1, 5, 0, 0);
  session.dispatch(1, 2, 0, 0);
  assert.deepEqual(writes, []);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], 'write');
  assert.ok(errors[0][1] instanceof Error);
  app.store = () => '[1]';
  session.dispatch(1, 4, '入力');
  assert.deepEqual(writes, ['[1]']);
  const error = new Error('保存用の変換に失敗');
  app.store = () => { throw error; };
  session.dispatch(1, 4, '入力中');
  assert.equal(errors.length, 2);
  assert.deepEqual(errors[1], ['write', error]);
});

test('書き込みに失敗した内容は再読み込み後も再試行する', () => {
  const {app, session, storage, errors, writes} = setup();
  const write = storage.write;
  storage.write = () => { throw new Error('空き容量不足'); };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 2, 0, 0);
  session.replace({...app, change: () => [4]}, {...storage, write});
  session.dispatch(1, 4, '下書き');
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, ['[1]']);
});

test('画面に差分のない変更も保存し、下書きだけなら失敗した保存だけを再試行する', () => {
  const {app, session, storage, errors, writes} = setup();
  session.start();
  const write = storage.write;
  storage.write = () => { throw new Error('保存できません'); };
  app.store = () => '[1]';
  session.dispatch(1, 4, '同じ表示');
  storage.write = write;
  app.change = () => new Float64Array([4]);
  session.dispatch(1, 4, '下書き');
  assert.deepEqual(writes, ['[1]']);
  app.store = assert.fail;
  session.dispatch(1, 4, '下書きの続き');
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, ['[1]']);
});

test('初回のJSON作成に失敗しても、次に入力した下書きで以前の保存項目を消さない', () => {
  const {app, session, errors, writes} = setup('[{"title":"本","color":"blue"}]');
  app.store = () => '';
  session.start();
  assert.equal(errors.length, 1);
  app.store = () => '[{"title":"本"}]';
  session.dispatch(1, 4, '下書き');
  assert.deepEqual(writes, []);
  app.event = () => {
    app.store = () => '[{"title":"洗濯"}]';
    return [1];
  };
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, ['[{"title":"洗濯"}]']);
});

test('起動時と変更直前の変換に失敗しても、初回の確定で作れたデータを空の保存先に書き込む', () => {
  const {app, session, errors, writes} = setup(null);
  app.store = () => '';
  app.event = () => {
    app.store = () => '[1]';
    return [1];
  };
  session.start();
  session.dispatch(1, 5, 0, 0);
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, ['[1]']);
});

test('変換に失敗したまま確定しても、復旧後に端末の内容と比較して保存する', () => {
  const {app, session, errors, writes} = setup('[1]');
  app.store = () => '';
  session.start();
  session.dispatch(1, 2, 0, 0);
  app.store = () => '[1,2]';
  session.retry();
  session.retry();
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, ['[1,2]']);
});

test('表示だけの更新では保存に失敗した内容だけを再試行する', () => {
  const {app, session, storage, writes, errors} = setup('[1]');
  const write = storage.write;
  session.start();
  storage.write = () => { throw new Error('一時的に書き込めません'); };
  app.store = () => '[1,2]';
  session.dispatch(1, 5, 0, 0);
  storage.write = write;
  app.event = () => [4, 2, 2, 1, 50];
  session.dispatch(2, 6, 0, 0);
  app.store = assert.fail;
  session.dispatch(2, 6, 0, 0);
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, ['[1,2]']);
});

test('初回の変換失敗が下書き中に復旧しても、空の保存先は確定するまで作らない', () => {
  const {app, session, errors, writes} = setup(null);
  let calls = 0;
  app.store = () => ++calls <= 2 ? '' : '[]';
  app.change = () => [4];
  session.start();
  session.dispatch(1, 4, '本');
  session.retry();
  assert.equal(errors.length, 1);
  assert.deepEqual(writes, []);
  app.event = () => {
    app.store = () => '["本"]';
    return [1];
  };
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, ['["本"]']);
});

test('保存失敗後にアプリを離れると最新の確定内容を再試行し、解消後は再変換しない', () => {
  const {app, session, storage, errors, writes} = setup();
  const write = storage.write;
  storage.write = () => { throw new Error('空き容量不足'); };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  app.store = () => '[2]';
  session.dispatch(1, 2, 0, 0);
  session.retry();
  assert.equal(errors.length, 1);
  storage.write = write;
  session.retry();
  app.store = assert.fail;
  session.retry();
  assert.deepEqual(writes, ['[2]']);
  assert.equal(errors.length, 1);
});

test('保存失敗の後に保存先が変わったら、前の内容は再試行しない', () => {
  const {app, session, storage, writes} = setup();
  const write = storage.write;
  storage.write = () => { throw new Error('空き容量不足'); };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  session.replace({...app, store: () => '[2]'}, {...storage, key: '別の保存先', write});
  session.retry();
  assert.deepEqual(writes, []);
});

test('書き込みの直後に例外が起きても、取り消した変更が再起動で復活しない', () => {
  const {app, storage, session, errors} = setup();
  let saved = '[]';
  let attempts = 0;
  storage.read = () => saved;
  storage.write = json => {
    saved = json;
    if (++attempts === 1) throw new Error('書き込み結果が不明');
  };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  assert.equal(saved, '[1]');
  app.store = () => '[]';
  session.dispatch(1, 2, 0, 0);
  session.retry();
  assert.equal(saved, '[]');
  assert.equal(attempts, 2);
  assert.equal(errors.length, 1);
});

test('例外の直前に書き込めていた内容は重ねて保存しない', () => {
  const {app, storage, session, writes} = setup();
  storage.read = () => writes.at(-1);
  storage.write = json => {
    writes.push(json);
    throw new Error('書き込み結果が不明');
  };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  session.retry();
  session.retry();
  assert.deepEqual(writes, ['[1]']);
});

test('画面を作り直すときに保存先が復旧していればその場で再試行する', () => {
  const {app, storage, session, writes} = setup();
  const write = storage.write;
  storage.write = () => { throw new Error('容量不足'); };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  storage.write = write;
  // 画面の再作成に未対応のアプリでも未保存のJSONを使う。
  app.load = json => {
    assert.equal(json, '[1]');
    return [1];
  };
  session.start();
  assert.deepEqual(writes, ['[1]']);
  app.store = assert.fail;
  session.retry();
});
