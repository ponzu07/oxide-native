'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

function screen(t, platform) {
  let launch;
  let emit;
  let page;
  const rn = require.resolve('react-native');
  const oxide = require.resolve('oxide-native');
  const previous = require.cache[rn];
  t.after(() => {
    if (previous) require.cache[rn] = previous;
    else delete require.cache[rn];
    delete require.cache[oxide];
    delete globalThis.__DEV__;
    delete globalThis.nativeFabricUIManager;
  });
  const alerts = [];
  const listeners = new Set();
  const AppState = {
    currentState: 'active',
    addEventListener(event, handle) {
      assert.equal(event, 'change');
      listeners.add(handle);
      return {remove: () => listeners.delete(handle)};
    },
  };
  const state = value => {
    AppState.currentState = value;
    for (const handle of [...listeners]) handle(value);
  };
  const events = {addEventListener() { return {remove() {}}; }};
  require.cache[rn] = {loaded: true, exports: {
    AppRegistry: {registerRunnable(_, run) { launch = run; }},
    AppState, Alert: {alert: title => alerts.push(title)},
    BackHandler: events,
    Keyboard: {addListener: events.addEventListener},
    Platform: {OS: platform},
  }};
  globalThis.__DEV__ = true;
  globalThis.nativeFabricUIManager = {
    createNode(tag, name, root, props, handle) { return {handle}; },
    appendChild() {},
    registerEventHandler(handler) { emit = handler; },
    cloneNodeWithNewProps(node) { return node; },
    cloneNodeWithNewChildren(node) { return node; },
    completeRoot(tag, [root]) { page = root.handle.children[0]; },
    dispatchCommand(node, action) { assert.ok(['hotspotUpdate', 'setPressed'].includes(action)); },
  };
  const {register} = require('oxide-native');
  const writes = [];
  const title = () => page.children[0].children[0].props.text;
  const field = () => page.children[1];
  const storage = {
    read: () => writes.at(-1), onError: assert.fail,
    write: json => writes.push(json),
  };
  const ask = () => {
    const button = page.children[4];
    const touch = {identifier: 1, timestamp: 55, pageX: 3, pageY: 4, locationX: 3, locationY: 4};
    emit(button, 'topTouchStart', touch);
    emit(button, 'topTouchEnd', {...touch, timestamp: 62});
  };
  return {
    alerts, state, register, launch: args => launch(args), emit: (...args) => emit(...args),
    change: (text, eventCount) => emit(field(), 'topChange', {text, eventCount}),
    title, field, ask, storage, writes, button: index => page.children[index],
  };
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で再読み込みと画面の再作成をまたいで復帰時に保存を再試行する', async t => {
    const {alerts, state, register, launch, change, field, storage, writes} = screen(t, platform);
    const {showStorageError} = require('oxide-native');
    const write = storage.write;
    let send;
    const subscribe = notify => { send = notify; };
    storage.key = 'calendar';
    storage.write = () => { throw new Error('空き容量不足'); };
    storage.onError = action => showStorageError(action, '予定');
    register(await import('../generated/app.mjs?pause-' + platform), storage, {subscribe});
    launch({rootTag: 1});
    change('メモ📚', 1);
    state('background');
    send('予定/朝');
    send('予定/夜🌙');
    await Promise.resolve();
    register(await import('../generated/app.mjs?resume-' + platform), storage, {subscribe});
    launch({rootTag: 2});
    assert.deepEqual(writes, []);
    storage.write = write;
    state('active');
    await Promise.resolve();
    assert.deepEqual(writes.map(JSON.parse), ['夜🌙']);
    assert.deepEqual(alerts, []);
    assert.equal(field().value, 'メモ📚');
  });

  test(platform + 'の通知を順に反映し、再読み込みしたら古い通知元を切り離す', async t => {
    const {register, launch, emit, title, field, ask, storage, writes, button: at} = screen(t, platform);
    const stops = [];
    const sources = [];
    const subscribe = send => {
      const id = sources.push(send);
      const stop = () => {
        stops.push(id);
        send('予定/終了時の通知');
      };
      return id === 1 ? {remove: stop} : stop;
    };
    const first = await import('../generated/app.mjs?' + platform);
    const second = await import('../generated/app.mjs?next-' + platform);
    register(first, storage, {subscribe});
    assert.equal(sources.length, 0);
    launch({rootTag: 1});
    launch({rootTag: 1});
    assert.equal(sources.length, 1);
    const draft = field();
    emit(draft, 'topChange', {eventCount: 1, text: '下書き📚'});
    assert.throws(() => sources[0](42), TypeError);
    sources[0]('予定/朝');
    sources[0]('別の通知');
    sources[0]('予定/夜🌙');
    assert.equal(title(), '');
    await Promise.resolve();
    assert.equal(title(), '夜🌙');
    assert.deepEqual(writes.map(JSON.parse), ['朝', '夜🌙']);
    sources[0]('予定/再読み込み前');
    register(second, storage, {subscribe});
    sources[0]('予定/古い通知');
    sources[1]('予定/明日');
    await Promise.resolve();
    assert.equal(title(), '明日');
    assert.ok(field() === draft);
    assert.equal(field().value, '下書き📚');
    sources[1]('予定/切り替え前');
    launch({rootTag: 2});
    sources[1]('予定/古い画面');
    await Promise.resolve();
    assert.equal(title(), '明日');
    assert.equal(field().value, '');
    sources[2]('予定/翌週');
    await Promise.resolve();
    assert.deepEqual(writes.map(JSON.parse), ['朝', '夜🌙', '明日', '翌週']);
    assert.deepEqual(stops, [1, 2]);
    const pressDuring = async (value, index = 3) => {
      const button = at(index);
      const touch = {identifier: 1, timestamp: 42, pageX: 3, pageY: 4, locationX: 3, locationY: 4};
      emit(button, 'topTouchStart', touch);
      sources[2]('予定/' + value);
      await Promise.resolve();
      emit(button, 'topTouchEnd', {...touch, timestamp: 46});
    };
    await pressDuring('今週', 2);
    assert.equal(title(), '翌週の控え');
    assert.deepEqual(writes.slice(-2).map(JSON.parse), ['今週', '翌週の控え']);
    await pressDuring('午前中');
    assert.equal(title(), '午前中を確定');
    await pressDuring('締切');
    assert.equal(title(), '締切');
    assert.deepEqual(writes.slice(-3).map(JSON.parse), ['午前中', '午前中を確定', '締切']);
    register(second, storage);
    sources[2]('予定/受け取り終了');
    await Promise.resolve();
    assert.equal(title(), '締切');
    assert.deepEqual(stops, [1, 2, 3]);

    // 端末のダイアログで選択した結果を、操作を始めた画面だけに戻す。
    const requests = [];
    const onCommand = (value, send) => requests.push({value, send});
    register(first, storage, {onCommand});
    emit(field(), 'topChange', {eventCount: 2, text: '買い物🍒'});
    ask();
    assert.equal(requests.length, 0);
    await Promise.resolve();
    assert.equal(requests[0].value, '確認/買い物🍒/締切');
    requests[0].send('予定/明後日');
    await Promise.resolve();
    assert.equal(title(), '明後日');
    assert.equal(field().value, '買い物🍒');
    ask();
    register(second, storage, {onCommand, subscribe});
    requests[0].send('予定/古いダイアログ');
    await Promise.resolve();
    assert.equal(title(), '明後日');
    assert.equal(requests.length, 1);
    ask();
    await Promise.resolve();
    assert.equal(requests[1].value, '確認/買い物🍒/明後日');
    launch({rootTag: 3});
    requests[1].send('予定/画面再作成前の返事');
    sources.at(-1)('予定/来週');
    await Promise.resolve();
    assert.equal(title(), '来週');
    assert.deepEqual(writes.slice(-2).map(JSON.parse), ['明後日', '来週']);
    assert.deepEqual(stops, [1, 2, 3, 4]);
  });

  test(platform + 'で通知の再接続に失敗しても下書きと元の通知と保存先を保つ', async t => {
    const {register, launch, change, title, field, ask, writes, storage} = screen(t, platform);
    const first = await import('../generated/app.mjs?notify-' + platform);
    const next = await import('../generated/app.mjs?reconnect-' + platform);
    let old;
    let stop = 0;
    const requests = [];
    const onCommand = (value, send) => requests.push({value, send});
    register(first, storage, {
      subscribe(send) { old = send; return () => stop++; },
      onCommand,
    });
    launch({rootTag: 1});
    change('読書📚', 1);
    const original = field();
    const warn = t.mock.method(console, 'warn', () => {});
    const failure = new Error('通知に接続できません');
    let rejected;
    register(first, {...storage, key: '別の保存先', read: () => '"別の予定"', write: assert.fail}, {
      subscribe(send) {
        rejected = send;
        send('予定/未接続');
        throw failure;
      },
    });
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(warn.mock.calls[0].arguments[1], failure);
    rejected('予定/接続失敗後');
    await Promise.resolve();
    assert.equal(title(), '');
    assert.equal(stop, 0);
    assert.ok(field() === original);
    ask();
    await Promise.resolve();
    assert.equal(requests.shift().value, '確認/読書📚/');
    assert.deepEqual(writes, []);
    old('予定/夕方');
    await Promise.resolve();
    assert.equal(title(), '夕方');
    assert.equal(field().value, '読書📚');
    change('読書📚会', 2);
    ask();
    await Promise.resolve();
    assert.equal(requests[0].value, '確認/読書📚会/夕方');
    register(next, storage, {subscribe(send) { send('予定/夜'); }});
    assert.equal(stop, 1);
    old('予定/昨日');
    requests[0].send('予定/古い返事');
    await Promise.resolve();
    assert.deepEqual(writes.map(JSON.parse), ['夕方', '夜']);
    assert.equal(field().value, '読書📚会');
  });

  test(platform + 'で元の通知の解除に失敗しても新しい通知を一度だけ反映する', async t => {
    const {register, launch, change, title, field, storage, writes} = screen(t, platform);
    const first = await import('../generated/app.mjs?stop-' + platform);
    const next = await import('../generated/app.mjs?started-' + platform);
    const failure = new Error('解除失敗');
    let stale;
    register(first, storage, {subscribe(send) {
      stale = send;
      return {remove() { send('予定/解除中'); throw failure; }};
    }});
    launch({rootTag: 1});
    change('返却', 1);
    const warn = t.mock.method(console, 'warn', () => {});
    let latest;
    register(next, storage, {subscribe(send) {
      latest = send;
      send('予定/明日');
    }});
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(warn.mock.calls[0].arguments[1], failure);
    stale('予定/古い');
    latest('予定/明後日');
    await Promise.resolve();
    assert.equal(title(), '明後日');
    assert.equal(field().value, '返却');
    assert.deepEqual(writes.map(JSON.parse), ['明日', '明後日']);
  });
}
