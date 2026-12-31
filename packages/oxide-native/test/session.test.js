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

test('Rustが端末に依頼した内容は描画と保存の後に一度だけ渡す', () => {
  for (const native of [false, true]) {
    const {app, storage, writes, errors} = setup();
    const frame = [12, 3, 0x672c, 0x1f4da, 0, 2, 1, 0];
    const reply = native ? frame.slice() : new Float64Array(frame);
    const log = [];
    let value = 0;
    app.event = () => { value++; return reply; };
    app.store = () => {
      if (value) reply.fill(0);
      return JSON.stringify(value);
    };
    const session = createSession(app, storage, changes => log.push([...changes]),
      text => log.push([text, writes.slice()]));
    session.start();
    session.dispatch(1, 2, 1, 1);
    assert.deepEqual(log, [[1], [2, 1, 0], ['本📚\0', ['1']]]);
    assert.deepEqual(errors, []);
  }
});

test('表示に変化がない戻る操作と自動保存する下書きでも依頼を処理する', () => {
  const {app, storage, writes} = setup();
  const commands = [];
  const frames = [];
  let saved = '0';
  app.store = () => saved;
  app.event = () => [12, 0];
  app.change = () => { saved = '1'; return [12, 1, 65, 4]; };
  storage.saveOnEdit = true;
  const session = createSession(app, storage, changes => frames.push(changes),
    value => commands.push(value));
  session.start();
  assert.equal(session.dispatch(0, 8, 0, 0), true);
  session.dispatch(2, 4, '下書き');
  assert.deepEqual(commands, ['', 'A']);
  assert.deepEqual(writes, ['1']);
  assert.deepEqual(frames, [[1]]);
});

test('外部通知で表示だけを更新したときは入力欄の自動保存を起動しない', () => {
  const {app, storage, writes, errors} = setup();
  storage.saveOnEdit = true;
  const frames = [];
  let stores = 0;
  let value = '[]';
  app.store = () => { stores++; return value; };
  app.change = (id, message) => {
    assert.equal(id, 0);
    if (message === '無視') return [];
    if (message === '表示') return [4, 2, 1, 0];
    value = JSON.stringify([message]);
    return [8];
  };
  const session = createSession(app, storage, changes => frames.push(changes));
  session.start();
  session.dispatch(0, 4, '無視');
  session.dispatch(0, 4, '表示');
  assert.equal(stores, 1);
  session.dispatch(0, 4, '保存📚');
  assert.equal(stores, 2);
  assert.deepEqual(frames, [[1], [4, 2, 1, 0]]);
  assert.deepEqual(writes, ['["保存📚"]']);
  assert.deepEqual(errors, []);
});

test('入力ごとの自動保存を指定したときだけ下書きの保存対象を比較する', () => {
  for (const saveOnEdit of [true, false, undefined]) {
    const {app, storage, writes, errors} = setup();
    storage.saveOnEdit = saveOnEdit;
    const frames = [];
    const session = createSession(app, storage, changes => frames.push(changes));
    let value = '[]';
    let conversions = 0;
    app.store = () => { conversions++; return value; };
    app.change = (id, text) => {
      value = JSON.stringify([text]);
      return [4];
    };
    app.event = () => [4];
    session.start();
    session.dispatch(1, 4, '📚\n');
    session.dispatch(1, 4, '📚\n');
    session.dispatch(1, 4, '📚\n返却');
    session.dispatch(1, 2, 0, 0);
    assert.equal(conversions, saveOnEdit ? 4 : 1);
    assert.deepEqual(writes, saveOnEdit ? [JSON.stringify(['📚\n']), value] : []);
    assert.deepEqual(frames, [[1]]);
    assert.deepEqual(errors, []);
  }
});

test('下書きを保存できなければ最新の内容を再試行し、読み込めないときは上書きしない', () => {
  const {app, session, storage, errors, writes} = setup();
  storage.saveOnEdit = true;
  app.change = () => [4];
  session.start();
  const write = storage.write;
  storage.write = () => { throw new Error('保存できません'); };
  app.store = () => '["下書き"]';
  session.dispatch(1, 4, '下書き');
  app.store = () => '["下書き2"]';
  session.dispatch(1, 4, '下書き2');
  assert.deepEqual(errors.map(([action]) => action), ['write']);
  storage.write = write;
  session.retry();
  assert.deepEqual(writes, ['["下書き2"]']);
  storage.read = () => { throw new Error('読み込めません'); };
  session.start();
  app.store = () => '["別の内容"]';
  session.dispatch(1, 4, '別の内容');
  assert.deepEqual(writes, ['["下書き2"]']);
  assert.deepEqual(errors.map(([action]) => action), ['write', 'read']);
});

test('戻る処理がない旧版ではOSに戻し、画面に出ない変更も保存できる', () => {
  const {app, storage, writes, errors} = setup();
  const renders = [];
  const session = createSession(app, storage, changes => renders.push(changes));
  session.start();
  assert.equal(session.dispatch(0, 8, 0, 0), false);
  app.event = () => [8];
  app.store = () => '[1]';
  assert.equal(session.dispatch(0, 8, 0, 0), true);
  assert.deepEqual(renders, [[1]]);
  assert.deepEqual(writes, ['[1]']);
  app.event = () => [4];
  app.store = () => { throw new Error('保存用の変換は不要'); };
  assert.equal(session.dispatch(0, 8, 0, 0), true);
  assert.deepEqual(renders, [[1]]);
  assert.deepEqual(errors, []);
});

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

test('保存先のないアプリは画面ごとに初期状態から始める', () => {
  const {app} = setup();
  let starts = 0;
  app.start = () => [++starts];
  app.event = () => assert.fail('以前の画面を引き継いでいます');
  const session = createSession(app, null, () => {});
  session.start();
  session.start();
  assert.equal(starts, 2);
});

test('画面を作り直すときだけ読めなかった保存先は、以前の内容を確認してから更新する', () => {
  for (const saved of ['[1]', '[9]', null]) {
    const {app, storage, session, errors, writes} = setup('[1]');
    storage.key = 'tasks';
    session.start();
    storage.read = () => { throw new Error('使用中'); };
    app.event = () => [1];
    app.start = () => assert.fail('作業中の画面が消えました');
    session.start();
    app.store = () => '[1,2]';
    session.dispatch(1, 5, 0, 0);
    assert.deepEqual(writes, []);
    storage.read = () => saved;
    session.retry();
    session.retry();
    assert.deepEqual(writes, saved === '[1]' ? ['[1,2]'] : []);
    assert.deepEqual(errors.map(([action]) => action), ['read']);
  }
});

test('再作成時に読み込めなかった保存先には書き込まない', () => {
  const {app, session, storage, writes, errors} = setup();
  storage.key = 'tasks';
  session.start();
  storage.read = () => { throw new Error('読み込めません'); };
  session.start();
  app.store = () => '[1]';
  session.dispatch(1, 2, 0, 0);
  assert.deepEqual(errors.map(([action]) => action), ['read']);
  assert.deepEqual(writes, []);
});

test('端末の保存内容が外部で更新または削除されたら、画面の再作成で読み直す', () => {
  const {app, session, storage, writes} = setup();
  const loaded = [];
  app.load = value => { loaded.push(value); return [1]; };
  app.start = () => { loaded.push(null); return [1]; };
  app.event = () => assert.fail('変更前の状態が残っています');
  storage.key = 'tasks';
  session.start();
  storage.read = () => '[2]';
  session.start();
  storage.read = () => null;
  session.start();
  assert.deepEqual(loaded, ['[]', '[2]', null]);
  assert.deepEqual(writes, []);
});

test('再作成の通知に対応していないアプリでは最後の保存内容から復元する', () => {
  const {app, session, storage} = setup();
  const loaded = [];
  app.load = value => { loaded.push(value); return [1]; };
  storage.key = 'tasks';
  session.start();
  session.start();
  assert.deepEqual(loaded, ['[]', '[]']);
});

test('保存先が不明な場合や切り替わった場合は同じ保存内容でも下書きを引き継がない', () => {
  const {app, session, storage} = setup();
  let loads = 0;
  app.load = () => [++loads];
  app.event = () => assert.fail('別の画面を引き継いでいます');
  session.start();
  session.start();
  storage.key = 'one';
  session.start();
  storage.key = 'two';
  session.start();
  assert.equal(loads, 4);
});

function interrupted() {
  const {app, session, storage, errors, writes} = setup();
  storage.key = 'tasks';
  let disk = '[]';
  let current;
  storage.read = () => disk;
  const save = storage.write;
  storage.write = () => { throw new Error('空き容量不足'); };
  app.load = json => { current = json; return [1]; };
  app.start = () => { current = '[]'; return [1]; };
  app.store = () => current;
  app.event = () => [1];
  session.start();
  current = '[1]';
  session.dispatch(1, 5, 0, 0);
  storage.write = json => { disk = json; save(json); };
  assert.equal(errors.length, 1);
  return {app, session, storage, errors, writes, saved: () => disk, change: json => { disk = json; }};
}

test('書き込みの再試行で別の更新や削除を取り消さない', () => {
  for (const saved of ['[9]', null]) {
    const {app, session, writes, change} = interrupted();
    change(saved);
    session.retry();
    session.dispatch(1, 5, 0, 0);
    assert.deepEqual(writes, []);
    session.start();
    assert.equal(app.store(), saved ?? '[]');
  }
});

test('未保存の変更があっても画面を作り直すときに外部の更新を反映する', () => {
  const {app, session, writes, change} = interrupted();
  change('[9]');
  session.start();
  assert.equal(app.store(), '[9]');
  session.retry();
  assert.deepEqual(writes, []);
});

test('再試行時に保存先のキーが変わっていたら前の内容を持ち込まない', () => {
  const {session, storage, writes} = interrupted();
  storage.key = 'other';
  session.retry();
  session.start();
  assert.deepEqual(writes, []);
});

test('保存先を一時的に読めなくても未保存の変更を維持し、復旧後に一度だけ書く', () => {
  const {app, session, storage, writes, saved} = interrupted();
  storage.read = () => { throw new Error('使用中'); };
  session.start();
  assert.equal(app.store(), '[1]');
  assert.deepEqual(writes, []);
  storage.read = saved;
  session.retry();
  session.retry();
  assert.deepEqual(writes, ['[1]']);
});

test('書き込み失敗後の再読み込みで、同じ保存先の新しい内容を古い画面で隠さない', () => {
  const {app, session, storage, writes, change} = interrupted();
  change('[9]');
  session.replace({...app}, {...storage});
  assert.equal(app.store(), '[9]');
  session.retry();
  assert.deepEqual(writes, []);
});

test('失敗後に別の処理が同じ内容を保存していたら次の変更だけを書く', () => {
  const {app, session, storage, writes, change} = interrupted();
  change('[1]');
  session.replace({...app}, {...storage});
  session.retry();
  assert.deepEqual(writes, []);
  app.load('[1,2]');
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, ['[1,2]']);
});

test('再読み込みで同じキーを読めないときは入力を引き継いで書き込みを止める', () => {
  const {app, storage, session, writes, errors} = setup();
  storage.key = 'tasks';
  session.start();
  let restored;
  const next = {...app, restore(bytes) { restored = bytes; return [1]; }};
  session.replace(next, {...storage, read() { throw new Error('使用中'); }});
  assert.deepEqual(restored, app.save());
  next.store = () => '[1]';
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors.map(([action]) => action), ['read']);
});

test('再読み込みで読めない間に確定した変更は、保存先の復旧後に一度だけ書く', () => {
  for (const value of ['[]', '[9]', null]) {
    const {app, session, storage, writes, errors} = setup();
    storage.key = 'tasks';
    session.start();
    const next = {...app};
    storage.read = () => { throw new Error('使用中'); };
    session.replace(next);
    next.store = () => '[1]';
    session.dispatch(1, 5, 0, 0);
    assert.deepEqual(writes, []);
    storage.read = () => value;
    session.retry();
    session.retry();
    assert.deepEqual(writes, value === '[]' ? ['[1]'] : []);
    assert.deepEqual(errors.map(([action]) => action), ['read']);
  }
});

test('再読み込みで保存先を読めなくても、形式の変換だけでは書き込まない', () => {
  const {app, session, storage, writes} = setup();
  storage.key = 'tasks';
  session.start();
  const next = {...app, store: () => '{"tasks":[]}'};
  const read = storage.read;
  storage.read = () => { throw new Error('使用中'); };
  session.replace(next);
  storage.read = read;
  session.retry();
  assert.deepEqual(writes, []);
  next.store = () => '{"tasks":[1]}';
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, ['{"tasks":[1]}']);
});

test('読み込みの復旧後に書けなかった場合は両方の失敗を一度ずつ通知する', () => {
  const {app, session, storage, writes, errors} = setup();
  storage.key = 'tasks';
  session.start();
  const read = storage.read;
  const write = storage.write;
  storage.read = () => { throw new Error('使用中'); };
  const next = {...app, store: () => '[1]'};
  session.replace(next);
  next.store = () => '[2]';
  session.dispatch(1, 5, 0, 0);
  storage.read = read;
  storage.write = () => { throw new Error('空き容量不足'); };
  session.retry();
  session.retry();
  storage.write = write;
  session.retry();
  session.retry();
  assert.deepEqual(writes, ['[2]']);
  assert.deepEqual(errors.map(([action]) => action), ['read', 'write']);
});

test('読み込めない間の確定後に画面の型が変わっても保存用のデータを復元する', () => {
  for (const busy of [true, false]) {
    const {app, session, storage, writes} = setup();
    storage.key = 'tasks';
    session.start();
    const read = storage.read;
    storage.read = () => { throw new Error('使用中'); };
    session.replace(app);
    app.store = () => '[1]';
    session.dispatch(1, 5, 0, 0);
    if (!busy) storage.read = read;
    let loaded;
    session.replace({...app, restore: () => [], load(json) { loaded = json; return [1]; }});
    assert.equal(loaded, '[1]');
    assert.deepEqual(writes, []);
    storage.read = read;
    session.retry();
    session.retry();
    assert.deepEqual(writes, ['[1]']);
  }
});

test('書き込み途中の失敗と読み取り失敗が続いても最後に確定した内容で復元する', () => {
  for (const saved of ['[]', '[1]', '[9]', null]) {
    const {app, session, storage, writes, change, saved: read} = interrupted();
    storage.read = () => { throw new Error('使用中'); };
    app.load('[1,2]');
    session.dispatch(1, 5, 0, 0);
    storage.read = read;
    change(saved);
    session.replace({...app, restore: () => []});
    const external = saved === null || saved === '[9]';
    assert.equal(app.store(), external ? saved ?? '[]' : '[1,2]');
    session.retry();
    session.retry();
    assert.deepEqual(writes, external ? [] : ['[1,2]']);
  }
});

test('保存先を読めないまま再読み込みを繰り返しても形式の変換だけでは書き込まない', () => {
  const {app, session, storage, writes} = setup();
  storage.key = 'tasks';
  session.start();
  const read = storage.read;
  storage.read = () => { throw new Error('使用中'); };
  session.replace({...app});
  const next = {...app, store: () => '{"tasks":[]}'};
  session.replace(next);
  storage.read = read;
  session.retry();
  assert.deepEqual(writes, []);
  next.store = () => '{"tasks":[1]}';
  session.dispatch(1, 5, 0, 0);
  assert.deepEqual(writes, ['{"tasks":[1]}']);
});

test('画面の再作成に未対応でも保存先が読めない間は確定内容を保持する', () => {
  const {app, session, storage, writes} = setup('[1]');
  storage.key = 'tasks';
  let data;
  app.start = () => { data = '[]'; return [1]; };
  app.load = json => { data = json; return [1]; };
  app.store = () => data;
  session.start();
  const read = storage.read;
  storage.read = () => { throw new Error('使用中'); };
  session.start();
  assert.equal(data, '[1]');
  data = '[1,2]';
  session.dispatch(1, 5, 0, 0);
  session.start();
  assert.equal(data, '[1,2]');
  storage.read = read;
  session.retry();
  assert.deepEqual(writes, ['[1,2]']);
});

test('失敗した保存を取り消した後に画面の型が変わっても変更を復活させない', () => {
  for (const saved of ['[]', '[1]']) {
    const {app, session, storage, writes, change, saved: read} = interrupted();
    storage.read = () => { throw new Error('使用中'); };
    app.load('[]');
    session.dispatch(1, 5, 0, 0);
    change(saved);
    storage.read = read;
    session.replace({...app, restore: () => []});
    assert.equal(app.store(), '[]');
    session.retry();
    assert.deepEqual(writes, saved === '[]' ? [] : ['[]']);
  }
});

test('JSON変換の復旧後は古い保存内容で直前の編集を戻さない', () => {
  for (const remount of [true, false]) {
    for (const interrupted of [false, true]) {
      const {app, session, storage, errors, writes} = setup();
      storage.key = 'notes';
      storage.saveOnEdit = true;
      const latest = '["追記📚"]';
      let data;
      app.load = json => { data = json; return [1]; };
      app.store = () => data;
      app.change = (_, text) => { data = text; return [4]; };
      session.start();
      if (interrupted) {
        const write = storage.write;
        storage.write = () => { throw new Error('空き容量不足'); };
        session.dispatch(1, 4, '["途中"]');
        storage.write = write;
      }
      const store = app.store;
      app.store = () => {
        if (interrupted) throw new Error('変換失敗');
        return '';
      };
      session.dispatch(1, 4, latest);
      app.store = store;
      if (remount) {
        session.start();
      } else {
        session.replace({...app, restore: () => []});
      }
      assert.equal(data, latest);
      session.retry();
      session.retry();
      assert.deepEqual(writes, [latest]);
      assert.deepEqual(errors.map(([action]) => action), ['write']);
    }
  }
});

test('変換失敗後に別の更新があれば再読み込みで端末の内容を優先する', () => {
  const {app, session, storage, errors, writes} = setup();
  storage.key = 'tasks';
  session.start();
  app.store = () => '';
  session.dispatch(1, 5, 0, 0);
  let conversions = 0;
  app.store = () => { conversions++; return '["前の画面"]'; };
  storage.read = () => '["外部の変更"]';
  let loaded;
  session.replace({...app, load(json) { loaded = json; return [1]; }, store: () => loaded});
  session.retry();
  assert.equal(conversions, 0);
  assert.equal(loaded, '["外部の変更"]');
  assert.deepEqual(writes, []);
  assert.deepEqual(errors.map(([action]) => action), ['write']);
});

test('変換失敗が続いても旧版の画面を開発中の状態から再作成できる', () => {
  const {app, session, storage, errors, writes} = setup();
  storage.key = 'notes';
  let value;
  let current;
  app.load = json => { value = json; return [1]; };
  app.store = () => value;
  app.save = () => value;
  app.restore = state => { current = state; return [1]; };
  session.start();
  const store = app.store;
  app.store = () => '';
  value = '["追記"]';
  session.dispatch(1, 5, 0, 0);
  session.start();
  assert.equal(current, '["追記"]');
  app.store = store;
  session.retry();
  assert.deepEqual(writes, [current]);
  assert.deepEqual(errors.map(([action]) => action), ['write']);
});

test('新しい画面で未保存の内容を読めなければ、元の画面で編集と保存を続ける', () => {
  for (const invalid of [true, false]) {
    const {app, session, storage, errors, writes} = setup();
    storage.key = 'tasks';
    let value = '[]';
    const store = () => value;
    app.store = store;
    app.event = () => { value = '["追加"]'; return [1]; };
    session.start();
    const write = storage.write;
    if (invalid) app.store = () => '';
    else storage.write = () => { throw new Error('空き容量不足'); };
    session.dispatch(1, 5, 0, 0);
    const next = {...app, restore: () => [], load: () => [], start: () => assert.fail('編集を破棄')};
    assert.equal(session.replace(next, {...storage}), false);
    storage.write = write;
    app.store = store;
    app.event = () => { value = '["追加","追記"]'; return [1]; };
    session.dispatch(1, 5, 0, 0);
    session.retry();
    assert.deepEqual(writes, ['["追加","追記"]']);
    assert.deepEqual(errors.map(([action]) => action), ['write']);
  }
});

test('初期状態の変換と空の保存先の再読み込みが続けて失敗しても次の編集を保存する', () => {
  for (const remount of [true, false]) {
    for (const other of [null, '["別の更新"]']) {
      const {app, session, storage, errors, writes} = setup(null);
      storage.key = 'notes';
      let value = '';
      app.store = () => value;
      app.event = (_, phase) => {
        if (phase !== 5) return [];
        value = '["入力"]';
        return [1];
      };
      session.start();
      value = '[]';
      storage.read = () => { throw new Error('読めません'); };
      if (remount) session.start();
      else session.replace({...app, restore: () => []});
      storage.read = () => other;
      session.dispatch(1, 5, 0, 0);
      session.retry();
      assert.deepEqual(writes, other ? [] : [value]);
      assert.deepEqual(errors.map(([action]) => action), ['write', 'read']);
    }
  }
});

test('入力欄を離れて保存する場合と見た目だけを変える場合を分ける', () => {
  const {session, app, writes} = setup('0');
  let stored = '0';
  app.store = () => stored;
  app.event = (id, phase, focused) => {
    assert.equal(id, 1);
    assert.equal(phase, 14);
    stored = focused ? '1' : '2';
    return focused ? [4] : [8];
  };
  session.start();
  session.dispatch(1, 14, 1, 0);
  assert.deepEqual(writes, []);
  session.dispatch(1, 14, 0, 0);
  assert.deepEqual(writes, ['2']);
});

for (const step of ['切り替え先の起動', '編集中の状態の取得', '切り替え先の初回描画']) {
  test(step + 'で例外が発生したら元の保存先と保留中の変更を引き継ぐ', () => {
    const writes = [];
    const failures = [];
    let blocked = true;
    let json = '[]';
    const storage = {
      key: '本棚',
      read: () => writes.at(-1) ?? '[]',
      write(value) {
        if (blocked) throw new Error('後で保存');
        writes.push(value);
      },
      onError: what => failures.push(what),
    };
    const error = new Error('読み込み中断');
    const fail = () => { throw error; };
    const {app} = setup();
    app.store = () => json;
    app.event = () => [1];
    if (step === '編集中の状態の取得') app.save = fail;
    const session = createSession(app, storage, changes => {
      if (changes[0] === 9) fail();
    });
    session.start();
    json = '["図書館📚"]';
    session.dispatch(1, 2, 0, 0);
    assert.deepEqual(failures, ['write']);
    const other = [];
    const nextStorage = {
      ...storage, key: step === '編集中の状態の取得' ? storage.key : 'カレンダー',
      read: () => step === '編集中の状態の取得' ? '[]' : null,
      write: data => other.push(data),
    };
    const broken = {...app, start: step === '切り替え先の起動' ? fail : () => [9]};
    assert.throws(() => session.replace(broken, nextStorage), error);
    blocked = false;
    session.retry();
    session.retry();
    assert.deepEqual(writes, ['["図書館📚"]']);
    json = '["図書館📚", "絵本"]';
    session.dispatch(1, 2, 0, 0);
    assert.deepEqual(writes, ['["図書館📚"]', json]);
    assert.deepEqual(other, []);
    assert.deepEqual(failures, ['write']);
  });
}
