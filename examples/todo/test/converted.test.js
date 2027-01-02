'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createSession} = require('oxide-native/src/session');
const {createRenderer} = require('oxide-native/src/fabric');

// 変換したRustの画面を実際に中継に渡し、表示中の要素を操作する。
function screen(platform) {
  let frame;
  let emit;
  const selections = [];
  const fabric = {
    createNode(tag, name, rootTag, props, handle) {
      return {tag, name, props, handle, children: []};
    },
    appendChild(parent, child) { parent.children.push(child); },
    cloneNodeWithNewProps(node, props) {
      return {...node, props: {...node.props, ...props}};
    },
    cloneNodeWithNewChildren(node, children) { return {...node, children}; },
    completeRoot(tag, [root]) { frame = root; },
    registerEventHandler(handler) { emit = handler; },
    dispatchCommand(node, cmd) {
      if (cmd === 'focus') selections.push(node.tag);
    },
  };
  const nodes = (node) => [node, ...node.children.flatMap(nodes)];
  const field = () => nodes(frame).find(n => n.props.editable).handle;
  function button(label, index = 0) {
    const match = nodes(frame).filter(n =>
      ['checkbox', 'button'].includes(n.props.accessibilityRole) &&
      n.children[0].children[0].props.text === label)[index];
    assert.ok(match, label);
    return match;
  }
  return {
    fabric,
    selections,
    root: () => frame,
    background: () => frame.props.backgroundColor,
    pendingChange(text) {
      const target = field();
      const eventCount = target.eventCount + 1;
      return () => emit(target, 'topChange', {text, eventCount});
    },
    button,
    pendingTap(label) {
      const {handle} = button(label);
      return () => emit(handle, platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    },
    tap(label, index) {
      emit(button(label, index).handle, platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    },
    press(label, index) {
      const {handle} = button(label, index);
      const touch = {identifier: 0, pageX: 54, pageY: 30, locationX: 12, locationY: 14};
      emit(handle, 'topTouchStart', touch);
      return (cancel = false, dx = 0) =>
        emit(handle, cancel ? 'topTouchCancel' : 'topTouchEnd', {...touch, pageX: touch.pageX + dx});
    },
    nearEnd(height) {
      const scroll = nodes(frame).find(n => n.name === 'RCTScrollView');
      emit(scroll.handle, 'topScroll', {
        contentOffset: {y: height - 450}, contentSize: {height}, layoutMeasurement: {height: 300},
      });
    },
    type(text) {
      emit(field(), 'topChange', {text, eventCount: field().eventCount + 1});
    },
    submit(text = field().value) {
      const event = platform === 'ios' ? {text, eventCount: field().eventCount} : {text};
      emit(field(), 'topSubmitEditing', event);
    },
    field: () => field().value,
    editor: () => nodes(frame).find(n => n.props.editable),
    image: () => nodes(frame).find(n => n.name === 'RCTImageView'),
    title: text => nodes(frame).find(n => n.name === 'RCTText' && n.children[0].props.text === text),
    labels: () => nodes(frame).filter(n => n.name === 'RCTRawText').map(n => n.props.text),
  };
}

function open(module, storage, platform = 'android') {
  const ui = screen(platform);
  const renderer = createRenderer((...event) => session.dispatch(...event), ui.fabric, platform);
  const session = createSession(converted(module), storage, (changes, reset) => renderer.render(1, changes, reset));
  session.start();
  return {...ui, replace: (module, nextStorage) => session.replace(converted(module), nextStorage)};
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で操作するタスク名、完了状態と選択中の絞り込みを読み上げに伝える', async () => {
    const tasks = [{title: '図書館📚', done: false}, {title: '牛乳', done: false}];
    const app = open(await import('../generated/app.mjs?labels-' + platform), {
      read: () => JSON.stringify(tasks), write() {}, onError: assert.fail,
    }, platform);
    assert.equal(app.title('マイタスク').props.accessibilityRole, 'header');
    assert.ok(!app.title('図書館📚').props.accessibilityRole);
    const {tag, props: first} = app.button('○');
    const other = app.button('削除', 1);
    assert.equal(first.accessibilityLabel, '図書館📚を完了');
    assert.equal(first.accessibilityRole, 'checkbox');
    assert.equal(first.accessibilityState.checked, false);
    assert.equal(app.button('編集', 1).props.accessibilityLabel, '牛乳を編集');
    assert.equal(app.button('削除', 0).props.accessibilityLabel, '図書館📚を削除');
    app.tap('○');
    assert.equal(app.button('✓').tag, tag);
    assert.equal(app.button('削除', 1), other);
    assert.equal(app.title('図書館📚').props.textDecorationLine, 'line-through');
    assert.equal(app.button('✓').props.accessibilityState.checked, true);
    app.tap('✓');
    assert.equal(app.button('○').tag, tag);
    assert.equal(app.button('○').props.accessibilityState.checked, false);
    assert.equal(app.title('図書館📚').props.textDecorationLine, null);
    app.tap('○');
    assert.equal(app.button('すべて').props.accessibilityState.selected, true);
    assert.equal(app.button('未完了').props.accessibilityState.selected, false);
    const filter = app.button('未完了');
    app.tap('未完了');
    assert.equal(app.button('未完了').tag, filter.tag);
    assert.equal(app.button('すべて').props.accessibilityState.selected, false);
    assert.equal(app.button('未完了').props.accessibilityState.selected, true);
    assert.equal(app.button('削除').props.accessibilityLabel, '牛乳を削除');
    app.tap('編集');
    app.type('ミルク');
    app.tap('保存');
    assert.equal(app.button('編集').props.accessibilityLabel, 'ミルクを編集');
    assert.equal(app.button('削除').props.accessibilityLabel, 'ミルクを削除');
  });

  test(platform + 'でボタンを押した直後に届く入力を一度だけ確定する', async () => {
    const writes = [];
    const app = open(await import('../generated/app.mjs?typing-' + platform), {
      read: () => null, write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    }, platform);
    app.type('図書');
    const add = app.press('追加');
    app.type('図書館📚');
    add();
    add();
    assert.deepEqual(writes, [[{title: '図書館📚', done: false}]]);
    assert.equal(app.field(), '');
    app.tap('編集');
    const cancel = app.press('保存');
    app.type('予約');
    cancel(true);
    assert.equal(writes.length, 1);
    const save = app.press('保存');
    app.type('予約完了');
    save();
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1], [{title: '予約完了', done: false}]);
  });
}

function registeredScreen(t, appearance, dimensions, keyboard, platform = 'android', uiManager) {
  const ui = screen(platform);
  const styles = [];
  let launch;
  let notify;
  let back;
  const rn = require.resolve('react-native');
  const previous = require.cache[rn];
  t.after(() => {
    if (previous) require.cache[rn] = previous;
    else delete require.cache[rn];
    delete require.cache[require.resolve('oxide-native')];
    delete globalThis.__DEV__;
    delete globalThis.nativeFabricUIManager;
  });
  require.cache[rn] = {loaded: true, exports: {
    UIManager: uiManager,
    Keyboard: keyboard,
    Appearance: appearance,
    Dimensions: dimensions,
    StatusBar: {setBarStyle: style => styles.push(style)},
    AppRegistry: {registerRunnable(name, run) { assert.equal(name, 'main'); launch = run; }},
    BackHandler: {addEventListener(name, fn) {
      assert.equal(name, 'hardwareBackPress');
      assert.equal(back, undefined);
      back = fn;
      return {remove() { back = undefined; }};
    }},
    AppState: {addEventListener(name, fn) {
      assert.equal(name, 'change');
      assert.equal(notify, undefined);
      notify = fn;
      return {remove() { notify = undefined; }};
    }},
    Platform: {OS: platform},
    Image: {resolveAssetSource(id) {
      assert.equal(id, 42);
      return {uri: 'asset:/empty.png', width: 1536, height: 1024, scale: 1};
    }},
  }};
  globalThis.__DEV__ = true;
  globalThis.nativeFabricUIManager = ui.fabric;
  const {register} = require('oxide-native');
  return {ui, styles, register, launch: args => launch(args), stateListener: () => notify, backListener: () => back};
}

for (const [platform, available, useInsets] of [
  ['android', true, true],
  ['android', false, false],
  ['ios', true, false],
]) {
  test(platform + 'でセーフエリアを選び、回転後も維持する(追加の部品' + (available ? 'あり' : 'なし') + ')', async t => {
    let resize;
    const requests = [];
    const {ui, register, launch} = registeredScreen(t, undefined, {
      get: () => ({width: 411, height: 786}),
      addEventListener(_, fn) { resize = fn; return {remove() {}}; },
    }, undefined, platform, {
      hasViewManagerConfig(name) { requests.push(name); return available; },
    });
    register(await import('../generated/app.mjs?insets-' + platform + '-' + available), undefined, {images: {empty: 42}});
    launch({rootTag: 1});
    function checkInsets() {
      const {name, props} = ui.root();
      assert.equal(name, useInsets ? 'RNCSafeAreaView' : 'RCTSafeAreaView');
      assert.equal(props.mode, useInsets ? 'padding' : undefined);
      assert.deepEqual(props.edges, useInsets
        ? {top: 'additive', bottom: 'additive', left: 'additive', right: 'additive'}
        : undefined);
    }
    checkInsets();
    ui.type('図書館');
    resize({window: {width: 811, height: 359}});
    checkInsets();
    assert.equal(ui.field(), '図書館');
    assert.deepEqual(requests, platform === 'android' ? ['RNCSafeAreaView'] : []);
  });
}

test('大きな文字と狭い画面に合わせて操作を下に移し、入力中の文字と絞り込みを保つ', async t => {
  const large = {width: 320, height: 711, fontScale: 2};
  const wide = {width: 710, height: 320, fontScale: 2};
  let current = large;
  let resize, theme;
  const {ui, register, launch} = registeredScreen(t, {
    getColorScheme: () => 'dark',
    addChangeListener(fn) {
      theme = fn;
      return {remove() { theme = undefined; }};
    },
  }, {
    get(key) { assert.equal(key, 'window'); return current; },
    addEventListener(name, fn) {
      assert.equal(name, 'change');
      assert.equal(resize, undefined);
      resize = fn;
      return {remove() { resize = undefined; }};
    },
  });
  const writes = [];
  const storage = {
    key: 'window', read: () => '[{"title":"本","done":false}]',
    write: json => writes.push(JSON.parse(json)), onError: assert.fail,
  };
  register(await import('../generated/app.mjs?small'), storage);
  launch({rootTag: 1});
  assert.equal(ui.button('編集').props.flex, 1);
  assert.equal(ui.button('削除').props.flex, 1);
  assert.equal(ui.background(), 0xff102120 | 0);
  ui.tap('未完了');
  ui.tap('編集');
  assert.equal(ui.button('保存').props.flex, 1);
  const tag = ui.editor().tag;
  ui.type('本を');
  const ime = ui.pendingChange('本を読む');
  resize({window: {width: 0, height: 0}});
  assert.equal(ui.button('保存').props.flex, 1);
  current = wide;
  resize({window: current});
  assert.equal(ui.editor().tag, tag);
  assert.ok(!ui.button('保存').props.flex);
  assert.equal(ui.field(), '本を');
  ime();
  assert.equal(ui.field(), '本を読む');
  current = {...large, fontScale: 1};
  resize({window: current});
  assert.equal(ui.button('保存').props.flex, 1);
  current = {...current, width: 360};
  resize({window: current});
  assert.ok(!ui.button('保存').props.flex);
  current = {...current, fontScale: 1.5};
  resize({window: current});
  assert.equal(ui.button('保存').props.flex, 1);
  assert.equal(ui.editor().tag, tag);
  assert.equal(ui.field(), '本を読む');
  current = large;
  resize({window: current});
  theme({colorScheme: 'light'});
  assert.equal(ui.background(), 0xfff2f6f6 | 0);
  assert.equal(ui.editor().tag, tag);
  assert.equal(ui.button('取消').props.flex, 1);
  register(await import('../generated/app.mjs?window-reload'), storage);
  assert.equal(ui.field(), '本を読む');
  assert.equal(ui.button('未完了').props.accessibilityState.selected, true);
  assert.equal(ui.button('保存').props.flex, 1);
  assert.deepEqual(writes, []);
  const finish = ui.press('保存');
  resize({window: current});
  finish();
  assert.deepEqual(writes, [[{title: '本を読む', done: false}]]);
  const stale = resize;
  launch({rootTag: 2});
  stale({window: wide});
  assert.equal(ui.button('追加').props.flex, 1);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'の狭い縦画面で編集中の欄を広げ、回転後も保存と取消ができる', async t => {
    let resize;
    const listeners = new Map();
    const show = platform === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = platform === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const portrait = {width: 320, height: 711, fontScale: 2};
    const {ui, register, launch} = registeredScreen(t, undefined, {
      get: () => portrait,
      addEventListener(_, fn) { resize = fn; return {remove() {}}; },
    }, {
      addListener(key, fn) {
        listeners.set(key, fn);
        return {remove: () => listeners.delete(key)};
      },
    }, platform);
    const writes = [];
    const saved = '図書館📚 17:30';
    register(await import('../generated/app.mjs?edit-small-' + platform), {
      key: 'edit-small', read: () => '[{"title":"図書館","done":false}]',
      write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    });
    launch({rootTag: 1});
    ui.tap('編集');
    const tag = ui.editor().tag;
    ui.type('図書館📚 17');
    listeners.get(show)({endCoordinates: {height: 308, screenY: 403}});
    assert.equal(ui.button('保存').props.flex, 1);
    assert.equal(ui.button('取消').props.flex, 1);
    assert.ok(!ui.title('マイタスク'));
    const finish = ui.pendingChange(saved);
    resize({window: {width: 710, height: 320, fontScale: 2}});
    assert.equal(ui.editor().tag, tag);
    assert.ok(!ui.button('保存').props.flex);
    finish();
    listeners.get(hide)();
    assert.equal(ui.field(), saved);
    ui.tap('保存');
    assert.deepEqual(writes, [[{title: saved, done: false}]]);
    ui.tap('編集');
    ui.type('取り消す');
    resize({window: portrait});
    listeners.get(show)({endCoordinates: {height: 308, screenY: 403}});
    ui.tap('取消');
    assert.equal(ui.field(), '');
    assert.ok(ui.title(saved));
    assert.equal(writes.length, 1);
    assert.equal(ui.title('マイタスク').props.fontSize, 20);
  });

  for (const order of ['表示中', '画面が先', '閉じる通知が先']) {
    const visible = order === '表示中';
    const title = visible
      ? 'でキーボード表示中に画面の高さだけが変わっても、同じ追加ボタンを1回で操作できる'
      : 'で追加を押してキーボードが閉じたときに1件だけ保存する(' + order + ')';
    test(platform + title, async t => {
      const listeners = new Map();
      let resize;
      const height = visible ? 880 : 864;
      const {ui, register, launch} = registeredScreen(t, undefined, {
        get: () => ({width: 400, height, fontScale: 1}),
        addEventListener(_, fn) { resize = fn; return {remove() {}}; },
      }, {
        metrics: () => ({height: 280, screenY: height - 280}),
        addListener(key, fn) {
          listeners.set(key, fn);
          return {remove: () => listeners.delete(key)};
        },
      }, platform);
      const writes = [];
      register(await import('../generated/app.mjs?keyboard-resize-' + platform + order), {
        key: 'keyboard-resize', read: () => '[]',
        write: json => writes.push(JSON.parse(json)), onError: assert.fail,
      }, {images: {empty: 42}});
      launch({rootTag: 1});
      ui.type('図書館📚');
      const tag = ui.editor().tag;
      const add = ui.press('追加');
      const hide = listeners.get(platform === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide');
      if (order === '閉じる通知が先') hide();
      resize({window: {width: 400, height: visible ? 864 : 880, fontScale: 1}});
      if (order === '画面が先') hide();
      assert.equal(ui.editor().tag, tag);
      assert.deepEqual(writes, []);
      add();
      assert.deepEqual(writes, [[{title: '図書館📚', done: false}]]);
      assert.equal(ui.field(), '');
    });
  }

  test(platform + 'で追加を押している間にキーボードの高さだけが変わっても1件だけ保存する', async t => {
    const listeners = new Map();
    const {ui, register, launch} = registeredScreen(t, undefined, {
      get: () => ({width: 400, height: 880, fontScale: 1}),
      addEventListener() { return {remove() {}}; },
    }, {
      metrics: () => ({height: 280, screenY: 600}),
      addListener(key, fn) {
        listeners.set(key, fn);
        return {remove: () => listeners.delete(key)};
      },
    }, platform);
    const writes = [];
    register(await import('../generated/app.mjs?press-height-' + platform), {
      key: 'press-height', read: () => '[]',
      write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    }, {images: {empty: 42}});
    launch({rootTag: 1});
    ui.type('図書館');
    const add = ui.press('追加');
    const changed = platform === 'ios' ? 'keyboardDidChangeFrame' : 'keyboardDidShow';
    listeners.get(changed)({endCoordinates: {height: 310, screenY: 570}});
    assert.deepEqual(writes, []);
    add();
    assert.deepEqual(writes, [[{title: '図書館', done: false}]]);
    assert.ok(ui.title('図書館'));
    assert.equal(ui.field(), '');
  });

  test(platform + 'のキーボードと横画面に合わせて入力欄を保ち、タスクの表示領域を確保する', async t => {
    let resize;
    const listeners = new Map();
    const show = platform === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = platform === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const {ui, register, launch} = registeredScreen(t, undefined, {
      get: () => ({width: 320, height: 711, fontScale: 2}),
      addEventListener(_, fn) { resize = fn; return {remove() {}}; },
    }, {
      metrics: () => ({height: 390}),
      addListener(key, fn) {
        assert.ok(!listeners.has(key));
        listeners.set(key, fn);
        return {remove: () => listeners.delete(key)};
      },
    }, platform);
    const writes = [];
    register(await import('../generated/app.mjs?compact-' + platform), {
      key: 'compact', read: () => '[{"title":"本","done":false}]',
      write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    }, {images: {empty: 42}});
    launch({rootTag: 1});
    assert.ok(!ui.title('マイタスク'));
    const field = ui.editor().tag;
    assert.equal(ui.editor().props.disableFullscreenUI, platform === 'android' ? true : undefined);
    ui.type('本を');
    listeners.get(hide)();
    assert.equal(ui.title('マイタスク').props.fontSize, 24);
    resize({window: {width: 320, height: 403, fontScale: 2}});
    assert.equal(ui.title('マイタスク').props.fontSize, 20);
    assert.ok(!ui.button('追加').props.flex);
    const finish = ui.pendingChange('本を読む');
    listeners.get(show)({endCoordinates: {height: 180, screenY: 223}});
    resize({window: {width: 710, height: 320, fontScale: 2}});
    assert.ok(!ui.title('マイタスク'));
    assert.equal(ui.editor().tag, field);
    finish();
    assert.equal(ui.field(), '本を読む');
    assert.deepEqual(writes, []);
    listeners.get(hide)();
    ui.submit();
    assert.equal(writes[0][0].title, '本を読む');
    ui.tap('○');
    ui.tap('完了');
    ui.tap('削除');
    assert.ok(ui.title('完了したタスクはありません'));
    assert.ok(!ui.image());
    resize({window: {width: 320, height: 711, fontScale: 2}});
    assert.ok(ui.image());
    resize({window: {width: 710, height: 320, fontScale: 2}});
    ui.tap('元に戻す');
    assert.ok(ui.title('本を読む'));
    const previous = listeners.get(hide);
    launch({rootTag: 3});
    previous();
    assert.ok(!ui.title('マイタスク'));
    listeners.get(hide)();
    assert.ok(ui.title('マイタスク'));
  });
}

test('配色だけに対応するRustには画面サイズを送らない', async t => {
  let resize;
  const {ui, register, launch} = registeredScreen(t, undefined, {
    get: () => ({width: 320, height: 711, fontScale: 2}),
    addEventListener(_, fn) { resize = fn; return {remove() {}}; },
  });
  const wasm = await import('../generated/app.mjs?colors-only');
  register({...wasm, oxide_event(id, phase, x, y) {
    assert.notEqual(phase, 10);
    const length = wasm.oxide_event(id, phase, x, y);
    return phase === 9 && y === 1 ? 1 : length;
  }});
  launch({rootTag: 1});
  ui.type('編集');
  const finish = ui.press('追加');
  resize({window: {width: 400, height: 800, fontScale: 2}});
  finish();
  assert.ok(ui.title('編集'));
  assert.equal(ui.field(), '');
});

test('ダーク表示で起動し、入力と保存先を保ったまま配色を切り替える', async t => {
  let current = 'dark';
  let notify;
  const {ui, styles, register, launch} = registeredScreen(t, {
    getColorScheme: () => current,
    addChangeListener(fn) {
      assert.equal(notify, undefined);
      notify = fn;
      return {remove() { notify = undefined; }};
    },
  });
  const writes = [];
  const storage = {
    key: 'tasks', read: () => '[{"title":"返却","done":false}]',
    write: json => writes.push(JSON.parse(json)), onError: assert.fail,
  };
  register(await import('../generated/app.mjs?dark'), storage);
  launch({rootTag: 1});
  const editor = ui.editor();
  assert.equal(ui.background(), 0xff102120 | 0);
  assert.deepEqual(styles, ['light-content']);
  assert.equal(editor.props.backgroundColor, 0xff192d2d | 0);
  assert.equal(ui.title('返却').props.color, 0xffe6f5f2 | 0);
  ui.type('次の本📚');
  const ime = ui.pendingChange('次の本を借りる');
  current = 'light';
  notify({colorScheme: current});
  assert.equal(ui.editor().tag, editor.tag);
  assert.equal(ui.background(), 0xfff2f6f6 | 0);
  assert.deepEqual(styles, ['light-content', 'dark-content']);
  assert.equal(ui.editor().props.backgroundColor, -1);
  assert.equal(ui.field(), '次の本📚');
  ime();
  assert.equal(ui.field(), '次の本を借りる');
  current = 'dark';
  notify({colorScheme: current});
  register(await import('../generated/app.mjs?theme-reload'), storage);
  assert.equal(ui.editor().props.backgroundColor, editor.props.backgroundColor);
  assert.equal(ui.field(), '次の本を借りる');
  assert.deepEqual(writes, []);
  ui.submit();
  assert.deepEqual(styles, ['light-content', 'dark-content', 'light-content']);
  assert.deepEqual(writes, [[{title: '次の本を借りる', done: false}, {title: '返却', done: false}]]);
  const stale = notify;
  launch({rootTag: 2});
  stale({colorScheme: 'light'});
  assert.equal(ui.editor().props.backgroundColor, editor.props.backgroundColor);
  notify({colorScheme: null});
  assert.equal(ui.editor().props.backgroundColor, -1);
  assert.equal(styles.at(-1), 'dark-content');
});

test('配色に対応しないRustには押下中に通知せず、再読み込み後に対応を判定し直す', async t => {
  let notify;
  const {ui, styles, register, launch} = registeredScreen(t, {
    getColorScheme: () => 'dark',
    addChangeListener(fn) {
      notify = fn;
      return {remove() { notify = undefined; }};
    },
  });
  const wasm = await import('../generated/app.mjs?old-appearance');
  const calls = [];
  register({...wasm, oxide_event(id, phase, x, y) {
    if (phase !== 9) return wasm.oxide_event(id, phase, x, y);
    calls.push([id, x, y]);
    return 0;
  }});
  launch({rootTag: 1});
  ui.type('返却');
  const finish = ui.press('追加');
  notify({colorScheme: 'light'});
  finish();
  assert.ok(ui.labels().includes('返却'));
  assert.deepEqual(calls, [[0, 1, 1]]);
  assert.equal(ui.background(), -1);
  assert.deepEqual(styles, []);
  register(await import('../generated/app.mjs?new-appearance'));
  assert.equal(ui.background(), 0xff102120 | 0);
  notify({colorScheme: 'light'});
  assert.equal(ui.background(), 0xfff2f6f6 | 0);
  assert.deepEqual(styles, ['light-content', 'dark-content']);
  assert.ok(ui.labels().includes('返却'));
});

test('一覧が空のときだけ画像を表示し、再読み込みで差し替えと削除を反映する', async t => {
  const {ui, register, launch} = registeredScreen(t);
  register(await import('../generated/app.mjs?empty'), undefined, {images: {empty: 42}});
  launch({rootTag: 1});
  const {props} = ui.image();
  assert.equal(props.accessible, false);
  assert.deepEqual([props.width, props.height], [144, 96]);
  assert.deepEqual(props.source, [{uri: 'asset:/empty.png', width: 1536, height: 1024, scale: 1}]);
  ui.type('本を返す');
  ui.submit();
  assert.equal(ui.image(), undefined);
  ui.tap('完了');
  assert.equal(ui.image().props.source[0].uri, 'asset:/empty.png');
  const empty = {uri: 'file:///test/other.png'};
  register(await import('../generated/app.mjs?changed'), undefined, {images: {empty}});
  assert.deepEqual(ui.image().props.source, [empty]);
  register(await import('../generated/app.mjs?missing'));
  assert.equal(ui.image(), undefined);
  assert.ok(ui.title('完了したタスクはありません'));
});

test('表示中の画像だけを必要なときに探し、未登録の名前は空の枠にする', async t => {
  const {ui, register, launch} = registeredScreen(t);
  const requested = [];
  let source = 42;
  const images = name => {
    requested.push(name);
    return source;
  };
  register(await import('../generated/app.mjs?lookup'), undefined, {images});
  launch({rootTag: 1});
  assert.deepEqual(requested, ['empty']);
  assert.equal(ui.image().props.source[0].uri, 'asset:/empty.png');
  ui.type('新しい本');
  ui.submit();
  ui.tap('未完了');
  assert.deepEqual(requested, ['empty']);
  source = {uri: 'file:///new.png'};
  ui.tap('完了');
  assert.deepEqual(requested, ['empty', 'empty']);
  assert.deepEqual(ui.image().props.source, [source]);
  ui.tap('すべて');
  source = null;
  ui.tap('完了');
  assert.equal(ui.image(), undefined);
  assert.ok(ui.title('完了したタスクはありません'));
  const inherited = Object.create({empty: 42});
  register(await import('../generated/app.mjs?inherited'), undefined, {images: inherited});
  assert.equal(ui.image(), undefined);
});

test('Androidの戻る操作で編集と絞り込みを順番に解除し、最初の画面ではOSに任せる', async t => {
  const {ui, register, launch, backListener} = registeredScreen(t);
  register(await import('../generated/app.mjs?back'));
  launch({rootTag: 1});
  const back = backListener();
  assert.equal(back(), false);
  ui.type('本を返す');
  ui.submit();
  ui.tap('未完了');
  ui.type('予約');
  ui.tap('編集');
  ui.type('編集を取り消す');
  register(await import('../generated/app.mjs?back-reload'));
  assert.equal(back(), true);
  assert.equal(ui.field(), '予約');
  assert.ok(ui.labels().includes('本を返す'));
  assert.equal(ui.button('未完了').props.accessibilityState.selected, true);
  assert.equal(back(), true);
  assert.equal(ui.button('すべて').props.accessibilityState.selected, true);
  assert.equal(back(), false);
  assert.equal(ui.field(), '予約');
  launch({rootTag: 2});
  ui.tap('完了');
  assert.equal(back(), false);
  assert.equal(ui.button('完了').props.accessibilityState.selected, true);
  assert.equal(backListener()(), true);
  assert.equal(ui.button('すべて').props.accessibilityState.selected, true);
});

test('アプリを離れる直前に失敗した書き込みだけを再試行し、古い画面の通知は無視する', async t => {
  const {ui, register, launch, stateListener} = registeredScreen(t);
  const writes = [];
  const errors = [];
  let failed = true;
  const storage = {
    key: 'a',
    read: () => writes.at(-1),
    write(value) {
      if (failed) throw new Error('保存できません');
      writes.push(value);
    },
    onError: action => errors.push(action),
  };
  register(await import('../generated/app.mjs?temporary'));
  launch({rootTag: 1});
  const previous = stateListener();
  register(await import('../generated/app.mjs?background'), storage);
  ui.type('保存する');
  ui.submit();
  assert.deepEqual(errors, ['write']);
  failed = false;
  previous('inactive');
  assert.equal(writes.length, 0);
  previous('background');
  assert.deepEqual(writes.map(JSON.parse), [[{title: '保存する', done: false}]]);
  launch({rootTag: 11});
  assert.ok(ui.labels().includes('保存する'));
  failed = true;
  ui.type('次のタスク');
  ui.submit();
  failed = false;
  previous('background');
  assert.equal(writes.length, 1);
  stateListener()('background');
  assert.equal(writes.length, 2);
});

test('画面の再作成で入力途中の日本語と絞り込みを残し、古い画面からの確定を無視する', async t => {
  const {ui, register, launch} = registeredScreen(t);
  const writes = [];
  register(await import('../generated/app.mjs?draft-remount'), {
    key: 'tasks',
    read: () => writes.at(-1),
    write: data => writes.push(data),
    onError: assert.fail,
  });
  launch({rootTag: 1});
  ui.type('既存');
  ui.submit();
  ui.tap('完了');
  ui.type('図書かん📚');
  const late = ui.pendingChange('前の画面');
  const previous = ui.pendingTap('追加');
  launch({rootTag: 11});
  late();
  previous();
  assert.equal(ui.field(), '図書かん📚');
  assert.ok(ui.labels().includes('完了したタスクはありません'));
  assert.equal(writes.length, 1);
  ui.type('図書館📚');
  ui.submit();
  ui.tap('すべて');
  assert.deepEqual(JSON.parse(writes[1]).map(task => task.title), ['図書館📚', '既存']);
});

for (const failure of ['書き込み', '変換']) {
  test(failure + 'に失敗したまま画面を作り直しても最新のタスクを失わない', async t => {
    const {ui, register, launch, stateListener} = registeredScreen(t);
    const wasm = await import('../generated/app.mjs?remount-' + failure);
    const writes = [];
    const errors = [];
    let blocked = false;
    register({...wasm, oxide_store: () => blocked && failure === '変換' ? 0 : wasm.oxide_store()}, {
      key: 'a',
      read: () => writes.at(-1),
      write(json) {
        if (blocked) throw new Error('一時的に保存できません');
        writes.push(json);
      },
      onError: action => errors.push(action),
    });
    launch({rootTag: 1});
    ui.type('既存');
    ui.submit();
    blocked = true;
    ui.type('追加');
    ui.submit();
    const previous = stateListener();
    const late = ui.pendingChange('古い通知');
    launch({rootTag: 11});
    assert.ok(ui.labels().includes('追加'));
    ui.tap('○');
    launch({rootTag: 21});
    assert.ok(ui.labels().includes('既存'));
    assert.ok(ui.labels().includes('追加'));
    late();
    assert.equal(ui.field(), '');
    blocked = false;
    previous('background');
    assert.equal(writes.length, 1);
    stateListener()('background');
    stateListener()('background');
    assert.deepEqual(errors, ['write']);
    assert.equal(writes.length, 2);
    assert.deepEqual(JSON.parse(writes[1]), [{title: '追加', done: true}, {title: '既存', done: false}]);
  });
}

test('登録し直した保存先にだけ書き込み、保存を外した場合は端末の内容を引き継がない', async t => {
  const {ui, register, launch} = registeredScreen(t);
  const writes = [];
  const a = {key: 'a', read: () => writes.at(-1), write: assert.fail, onError: assert.fail};
  register(await import('../generated/app.mjs?register'), a);
  launch({rootTag: 1});
  ui.type('引き継ぐ');
  const read = t.mock.fn(a.read);
  register(await import('../generated/app.mjs?same-key'), {...a, read, write: json => writes.push(json)});
  assert.equal(read.mock.callCount(), 1);
  assert.equal(ui.field(), '引き継ぐ');
  ui.submit();
  assert.deepEqual(writes.map(JSON.parse), [[{title: '引き継ぐ', done: false}]]);
  const lateChange = ui.pendingChange('前の画面の入力');
  register(await import('../generated/app.mjs?no-save'));
  lateChange();
  assert.equal(ui.field(), '');
  assert.ok(!ui.labels().includes('引き継ぐ'));
  ui.type('保存しない');
  ui.submit();
  register(await import('../generated/app.mjs?register-again'), a);
  assert.ok(ui.labels().includes('引き継ぐ'));
  assert.ok(!ui.labels().includes('保存しない'));
  assert.equal(writes.length, 1);
});

test('連続入力では一覧を保存用に変換せず、入力エラーの解除と確定を反映する', async () => {
  const wasm = await import('../generated/app.mjs?draft');
  const tasks = [{title: '牛乳', done: true}];
  const writes = [];
  let stores = 0;
  const app = open({...wasm, oxide_store() {
    stores++;
    return wasm.oxide_store();
  }}, {read: () => JSON.stringify(tasks), write: json => writes.push(json), onError: assert.fail});
  assert.equal(stores, 1);
  app.submit();
  assert.ok(app.labels().includes('タスク名を入力してください'));
  app.type('本');
  assert.ok(!app.labels().includes('タスク名を入力してください'));
  const before = stores;
  assert.equal(before, 1);
  for (let i = 0; i < 100; i++) app.type('本を借りる📚' + i);
  assert.equal(stores, before);
  assert.equal(writes.length, 0);
  app.submit();
  assert.equal(stores, before + 1);
  assert.deepEqual(writes.map(JSON.parse), [[{title: '本を借りる📚99', done: false}, ...tasks]]);
});

for (const platform of ['android', 'ios']) {
  test(`${platform}の初回確定で変換が復旧したら、既存のタスクと追加分を再起動後も表示する`, async () => {
    const wasm = await import(`../generated/app.mjs?recover-${platform}`);
    for (const confirm of [app => app.submit(), app => app.tap('追加')]) {
      let saved = '[{"title":"牛乳","done":false}]';
      const errors = [];
      const storage = {
        read: () => saved,
        write: json => { saved = json; },
        onError: action => errors.push(action),
      };
      // 起動時、下書きの入力前、確定直前の3回は保存用のJSONを作れない。
      let calls = 0;
      const app = open({...wasm, oxide_store: () => ++calls <= 3 ? 0 : wasm.oxide_store()}, storage, platform);
      app.type('人参');
      confirm(app);
      assert.deepEqual(errors, ['write']);
      const restarted = open(wasm, storage, platform);
      assert.ok(restarted.labels().includes('牛乳'));
      assert.ok(restarted.labels().includes('人参'));
    }
  });

  test(`${platform}で100件ずつ切り替え、最後の1件の編集、削除と取り消し、絞り込みを行う`, async () => {
    const tasks = Array.from({length: 201}, (_, i) => ({title: '用事' + (i + 1), done: false}));
    const writes = [];
    const app = open(await import(`../generated/app.mjs?pages-${platform}`), {
      read: () => JSON.stringify(tasks), write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    }, platform);
    const items = () => app.labels().filter(label => label.startsWith('用事'));
    assert.ok(app.labels().includes('1 / 3'));
    app.tap('前へ');
    app.type('下書き');
    for (let i = 1; i <= 5; i++) app.nearEnd(i * 1400);
    assert.equal(items().length, 100);
    assert.equal(items().at(-1), '用事100');
    assert.ok(!app.labels().includes('さらに表示'));
    const stale = app.pendingTap('削除');
    app.tap('次へ');
    stale();
    assert.equal(items()[0], '用事101');
    assert.equal(items().length, 20);
    app.tap('さらに表示');
    assert.equal(items().length, 40);
    app.tap('次へ');
    app.tap('次へ');
    assert.deepEqual(items(), ['用事201']);
    assert.deepEqual(writes, []);
    app.tap('編集');
    assert.equal(app.field(), '用事201');
    app.type('用事201改');
    app.submit();
    assert.equal(app.field(), '下書き');
    app.tap('削除');
    assert.ok(app.labels().includes('2 / 2'));
    assert.equal(items()[0], '用事101');
    app.tap('元に戻す');
    assert.ok(app.labels().includes('3 / 3'));
    assert.deepEqual(items(), ['用事201改']);
    app.tap('未完了');
    assert.ok(app.labels().includes('1 / 3'));
    app.tap('次へ');
    app.tap('次へ');
    app.tap('○');
    assert.ok(app.labels().includes('2 / 2'));
    app.tap('完了');
    assert.deepEqual(items(), ['用事201改']);
    assert.ok(!app.labels().includes('次へ'));
    assert.equal(app.field(), '下書き');
    assert.deepEqual(writes.map(list => list.length), [201, 200, 201, 201]);
    assert.deepEqual(writes.at(-1)[200], {title: '用事201改', done: true});
  });

  test(`${platform}の長い一覧は順に表示し、絞り込み後も元のタスクを編集して全件を保存する`, async () => {
    const tasks = Array.from({length: 47}, (_, i) => ({title: '用事' + i, done: i % 2 === 1}));
    const writes = [];
    const wasm = await import(`../generated/app.mjs?long-${platform}`);
    let stores = 0;
    const app = open({...wasm, oxide_store() {
      stores++;
      return wasm.oxide_store();
    }}, {
      read: () => JSON.stringify(tasks), write: json => writes.push(JSON.parse(json)), onError: assert.fail,
    }, platform);
    const shown = () => app.labels().filter(label => label.startsWith('用事'));
    assert.equal(shown().length, 20);
    const first = app.button('編集').handle;
    const oldMore = app.pendingTap('さらに表示');
    app.type('下書き');
    app.nearEnd(1500);
    app.nearEnd(1500);
    oldMore();
    assert.equal(shown().length, 40);
    assert.ok(app.button('編集').handle === first);
    const appended = app.button('削除', 38).handle;
    assert.equal(app.field(), '下書き');
    app.nearEnd(3000);
    app.nearEnd(4000);
    assert.deepEqual(shown(), tasks.map(task => task.title));
    assert.ok(app.button('編集').handle === first);
    assert.ok(app.button('削除', 38).handle === appended);
    assert.ok(!app.labels().includes('さらに表示'));
    app.tap('完了');
    assert.equal(shown().length, 20);
    app.tap('さらに表示');
    assert.deepEqual(shown(), tasks.filter(task => task.done).map(task => task.title));
    assert.deepEqual(writes, []);
    app.tap('編集', 21);
    assert.equal(app.field(), '用事43');
    app.type('修正');
    assert.equal(stores, 1);
    app.submit();
    assert.equal(stores, 2);
    assert.equal(app.field(), '下書き');
    tasks[43].title = '修正';
    assert.deepEqual(writes, [tasks]);
    app.submit();
    assert.equal(shown().length, 19);
    assert.ok(app.labels().includes('下書き'));
    assert.deepEqual(writes[1], [{title: '下書き', done: false}, ...tasks]);
  });

  test(`${platform}の決定キーで追加と編集を確定し、作成中の下書きは保存しない`, async () => {
    const writes = [];
    const storage = {read: () => writes.at(-1), write: json => writes.push(json), onError: assert.fail};
    const app = open(await import(`../generated/app.mjs?submit-${platform}`), storage, platform);
    app.type('　');
    app.submit();
    assert.ok(app.labels().includes('タスク名を入力してください'));
    app.type('図書館📚');
    assert.equal(writes.length, 0);
    app.submit();
    assert.equal(app.field(), '');
    assert.ok(app.labels().includes('図書館📚'));
    app.type('次の本');
    assert.deepEqual(app.selections, []);
    const editor = app.editor().tag;
    app.tap('編集');
    assert.deepEqual(app.selections, [editor]);
    app.type('図書室📚');
    assert.deepEqual(app.selections, [editor]);
    app.replace(await import(`../generated/app.mjs?edit-${platform}`));
    assert.equal(app.field(), '図書室📚');
    app.submit();
    assert.equal(app.field(), '次の本');
    app.submit('図書室📚');
    assert.equal(app.field(), '次の本');
    assert.deepEqual(writes.map(JSON.parse), [
      [{title: '図書館📚', done: false}],
      [{title: '図書室📚', done: false}],
    ]);
    const restored = open(await import(`../generated/app.mjs?restart-${platform}`), storage, platform);
    assert.ok(restored.labels().includes('図書室📚'));
    assert.equal(restored.field(), '');
  });
}

test('確定したタスクだけを保存し、再起動後に完了状態と編集結果を復元する', async () => {
  const writes = [];
  const storage = {read: () => writes.at(-1), write: json => writes.push(json), onError: assert.fail};
  const app = open(await import('../generated/app.mjs'), storage);
  app.type('洗濯');
  assert.equal(writes.length, 0);
  app.tap('追加');
  assert.equal(app.field(), '');
  app.tap('編集');
  assert.equal(app.field(), '洗濯');
  app.type('洗濯する🧺');
  app.replace(await import('../generated/app.mjs?edit'));
  assert.equal(app.field(), '洗濯する🧺');
  assert.equal(JSON.parse(writes.at(-1))[0].title, '洗濯');
  const last = writes.length;
  app.tap('保存');
  app.tap('○');
  app.tap('未完了');
  assert.ok(!app.labels().includes('洗濯する🧺'));
  app.tap('完了');
  assert.ok(app.labels().includes('洗濯する🧺'));
  app.type('下書き');
  assert.equal(writes.length, last + 2);

  const restored = open(await import('../generated/app.mjs?restart'), storage);
  assert.ok(restored.labels().includes('洗濯する🧺'));
  assert.ok(restored.labels().includes('✓'));
  assert.equal(restored.field(), '');
  restored.tap('削除');
  assert.equal(writes.at(-1), '[]');
  restored.tap('元に戻す');
  assert.deepEqual(JSON.parse(writes.at(-1)), [{title: '洗濯する🧺', done: true}]);
});

test('読み込めなかった保存内容を空の一覧で上書きしない', async () => {
  const errors = [];
  const app = open(await import('../generated/app.mjs?invalid'), {
    read: () => 'invalid',
    write: assert.fail,
    onError: action => errors.push(action),
  });
  app.type('test');
  app.tap('追加');
  app.replace(await import('../generated/app.mjs?invalid-reload'));
  assert.ok(app.labels().includes('test'));
  app.tap('○');
  assert.deepEqual(errors, ['read']);
});

test('保存先を切り替えると切り替え先を読み込み、以前のタスクや下書きを持ちこまない', async () => {
  const a = JSON.stringify([{title: '買い物', done: true}]);
  const b = JSON.stringify([{title: '会議', done: false}]);
  const writes = [];
  const app = open(await import('../generated/app.mjs?home'), {
    read: () => a, write: assert.fail, onError: assert.fail,
  });
  app.type('卵');
  app.replace(await import('../generated/app.mjs?work'), {
    read: () => b, write: json => writes.push(json), onError: assert.fail,
  });
  assert.equal(app.field(), '');
  assert.ok(!app.labels().includes('買い物'));
  assert.ok(app.labels().includes('会議'));
  app.tap('○');
  assert.deepEqual(writes.map(JSON.parse), [[{title: '会議', done: true}]]);
});

test('同じ保存先では下書きを維持し、再読み込み後の保存処理を使う', async () => {
  const writes = [];
  const app = open(await import('../generated/app.mjs?old-storage'), {
    read: () => null, write: assert.fail, onError: assert.fail,
  });
  app.type('洗濯');
  app.replace(await import('../generated/app.mjs?new-storage'), {
    read: () => null, write: json => writes.push(json), onError: assert.fail,
  });
  assert.equal(app.field(), '洗濯');
  app.submit();
  assert.deepEqual(writes.map(JSON.parse), [[{title: '洗濯', done: false}]]);
});

test('空の保存先同士もキーで区別し、保存を解除したら書き込まない', async () => {
  const storage = {read: () => null, write: assert.fail, onError: assert.fail};
  const app = open(await import('../generated/app.mjs?key-a'), {...storage, key: 'a'});
  app.type('作業中');
  app.replace(await import('../generated/app.mjs?key-b'), {...storage, key: 'b'});
  assert.equal(app.field(), '');
  app.replace(await import('../generated/app.mjs?no-storage'), null);
  app.type('一時メモ');
  app.submit();
  assert.ok(app.labels().includes('一時メモ'));
});

test('保存先の切り替えで読み込みに失敗しても元の一覧や下書きを表示せず、両方を保護する', async () => {
  const errors = [];
  const a = {
    key: 'a', read: () => '[{"title":"個人","done":false}]', write: assert.fail, onError: assert.fail,
  };
  const app = open(await import('../generated/app.mjs?personal'), a);
  app.type('下書き');
  app.replace(await import('../generated/app.mjs?team'), {
    key: 'b',
    read() { throw new Error('利用できません'); },
    write: assert.fail,
    onError: action => errors.push(action),
  });
  assert.equal(app.field(), '');
  assert.ok(!app.labels().includes('個人'));
  app.type('チーム');
  app.submit();
  assert.deepEqual(errors, ['read']);
  app.replace(await import('../generated/app.mjs?personal-again'), a);
  assert.ok(app.labels().includes('個人'));
  assert.ok(!app.labels().includes('チーム'));
});

test('書き込みに失敗した直後に状態の型が変わっても、保存形式が同じなら確定したタスクを引き継ぐ', async () => {
  const writes = [];
  const errors = [];
  const storage = {
    key: 'a',
    read: () => null,
    write() { throw new Error('空き容量不足'); },
    onError: action => errors.push(action),
  };
  const old = await import('../generated/app.mjs?pending');
  const app = open({...old, oxide_save: () => 0}, storage);
  app.type('確定');
  app.submit();
  assert.deepEqual(errors, ['write']);
  app.replace(await import('../generated/app.mjs?recover'), {...storage, write: json => writes.push(json)});
  assert.ok(app.labels().includes('確定'));
  app.type('次の下書き');
  assert.deepEqual(writes.map(JSON.parse), [[{title: '確定', done: false}]]);
});

test('下書きと絞り込みだけでは新しい版で追加された保存項目を消さない', async () => {
  const saved = JSON.stringify([{title: '図書館', done: false, color: 'blue'}], null, 2);
  const writes = [];
  const app = open(await import('../generated/app.mjs?newer'), {
    read: () => saved, write: json => writes.push(json), onError: assert.fail,
  });
  app.type('下書き');
  app.tap('未完了');
  app.tap('編集');
  app.tap('取消');
  assert.deepEqual(writes, []);
  app.tap('追加');
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0]).map(task => task.title), ['下書き', '図書館']);
});

test('起動時から絞り込みまで変換に失敗しても、絞り込みや編集の取消で古い項目を消さない', async () => {
  const wasm = await import('../generated/app.mjs?failed-filter');
  let calls = 0;
  const errors = [];
  const writes = [];
  const app = open({...wasm, oxide_store: () => ++calls <= 2 ? 0 : wasm.oxide_store()}, {
    read: () => '[{"title":"牛乳","done":false,"color":"blue"}]',
    write: json => writes.push(json),
    onError: action => errors.push(action),
  });
  app.tap('未完了');
  app.tap('編集');
  app.tap('取消');
  assert.deepEqual(errors, ['write']);
  assert.deepEqual(writes, []);
  app.tap('○');
  assert.deepEqual(writes.map(JSON.parse), [[{title: '牛乳', done: true}]]);
});

test('読み込みエラー後の再起動で保存データを読めたら書き込みを再開する', async () => {
  let readable = false;
  const errors = [];
  const writes = [];
  const old = await import('../generated/app.mjs?locked');
  const app = open({...old, oxide_save: () => 0}, {
    read: () => readable ? '[{"title":"既存","done":false}]' : 'invalid',
    write: json => writes.push(json),
    onError: cause => errors.push(cause),
  });
  app.type('破棄');
  app.tap('追加');
  assert.deepEqual(writes, []);
  readable = true;
  app.replace(await import('../generated/app.mjs?unlocked'));
  assert.ok(app.labels().includes('既存'));
  app.type('追加分');
  app.tap('追加');
  assert.deepEqual(errors, ['read']);
  assert.deepEqual(writes.map(JSON.parse), [[{title: '追加分', done: false}, {title: '既存', done: false}]]);
});

test('状態の型が変わったら端末のデータから再開する', async () => {
  const saved = JSON.stringify([{title: '買い物', done: false}]);
  const storage = {read: () => saved, write: assert.fail, onError: assert.fail};
  const old = await import('../generated/app.mjs?before');
  const app = open({...old, oxide_save: () => 0}, storage);
  app.replace(await import('../generated/app.mjs?after'));
  app.type('下書き');
  assert.ok(app.labels().includes('買い物'));
});

test('書き込みに失敗したら一度だけ通知し、次の操作で保存し直す', async () => {
  const errors = [];
  let unavailable = true;
  let saved;
  const app = open(await import('../generated/app.mjs?retry'), {
    read: () => null,
    write(json) {
      if (unavailable) throw new Error('No space');
      saved = json;
    },
    onError: action => errors.push(action),
  });
  app.type('掃除');
  app.tap('追加');
  app.tap('○');
  assert.deepEqual(errors, ['write']);
  unavailable = false;
  app.tap('完了');
  assert.deepEqual(JSON.parse(saved), [{title: '掃除', done: true}]);
});

test('未保存の変更を取り消すと、次の変更での保存失敗を改めて通知する', async () => {
  const errors = [];
  let writes = 0;
  const app = open(await import('../generated/app.mjs?undo'), {
    read: () => '[{"title":"買い物","done":false}]',
    write() {
      writes++;
      throw new Error('No space');
    },
    onError: action => errors.push(action),
  });
  app.tap('削除');
  app.tap('元に戻す');
  assert.equal(writes, 1);
  app.tap('○');
  assert.equal(writes, 2);
  assert.deepEqual(errors, ['write', 'write']);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'の再読み込みで同じ保存先の更新や削除を以前の一覧で上書きしない', async () => {
    const initial = {title: '変更前', done: false};
    const edited = {title: '変更後', done: true};
    for (const changed of [[edited], []]) {
      let data = JSON.stringify([initial]);
      const writes = [];
      const storage = {
        key: 'tasks',
        read: () => data,
        write(json) { writes.push(JSON.parse(json)); data = json; },
        onError: assert.fail,
      };
      const id = platform + '-' + changed.length;
      const app = open(await import('../generated/app.mjs?before-' + id), storage, platform);
      app.type('下書き');
      const lateChange = app.pendingChange('前の入力');
      const lateTap = app.pendingTap('○');
      data = changed.length ? JSON.stringify(changed) : null;
      const updated = changed.length ? {...storage} : storage;
      app.replace(await import('../generated/app.mjs?after-' + id), updated);
      lateChange();
      lateTap();
      assert.equal(app.field(), '');
      assert.deepEqual(writes, []);
      app.type('追加分');
      app.submit();
      assert.deepEqual(writes, [[{title: '追加分', done: false}, ...changed]]);
      assert.ok(!app.labels().includes('変更前'));
    }
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'の再読み込みで読めなかった保存先が元のままなら保存を再開する', async () => {
    for (const external of [false, true]) {
      const original = {title: '既存', done: false};
      let data = JSON.stringify([original]);
      let blocked = false;
      const writes = [];
      const errors = [];
      const storage = {
        key: 'tasks',
        read() {
          if (blocked) throw new Error('使用中');
          return data;
        },
        write(json) { writes.push(JSON.parse(json)); data = json; },
        onError: action => errors.push(action),
      };
      const id = platform + '-' + external;
      const app = open(await import('../generated/app.mjs?locked-' + id), storage, platform);
      app.type('編集中');
      blocked = true;
      app.replace(await import('../generated/app.mjs?locked-again-' + id), {...storage});
      assert.equal(app.field(), '編集中');
      app.submit();
      assert.deepEqual(writes, []);
      if (external) data = null;
      blocked = false;
      app.tap('○');
      assert.deepEqual(errors, ['read']);
      assert.deepEqual(writes, external ? [] : [[{title: '編集中', done: true}, original]]);
      if (external) assert.equal(data, null);
    }
  });

  test(platform + 'で保存先を読めず以前の画面も復元できないとき、確定済みの一覧を引き継ぐ', async () => {
    for (const add of [false, true]) {
      const original = {title: '図書館', done: false};
      let data = JSON.stringify([original]);
      let busy = false;
      const writes = [];
      const storage = {
        key: 'tasks',
        read() {
          if (busy) throw new Error('使用中');
          return data;
        },
        write(json) { writes.push(JSON.parse(json)); data = json; },
        onError: action => assert.equal(action, 'read'),
      };
      const id = platform + '-' + add;
      const old = await import('../generated/app.mjs?tasks-before-' + id);
      const app = open({...old, oxide_save: () => 0}, storage, platform);
      busy = true;
      if (add) {
        const next = await import('../generated/app.mjs?tasks-busy-' + id);
        app.replace({...next, oxide_save: () => 0});
        app.type('返却📚');
        app.submit();
      }
      app.replace(await import('../generated/app.mjs?tasks-after-' + id));
      assert.ok(app.labels().includes('図書館'));
      assert.equal(app.labels().includes('返却📚'), add);
      assert.deepEqual(writes, []);
      busy = false;
      app.tap('○');
      assert.deepEqual(writes, [add
        ? [{title: '返却📚', done: true}, original]
        : [{...original, done: true}]]);
    }
  });
}

function keyboardScreen(t, opening) {
  const window = {width: 390, height: 740, fontScale: 1};
  const events = new Map();
  const sample = registeredScreen(t, undefined, {get: () => window}, {
    metrics: () => opening,
    addListener(name, fn) {
      assert.ok(!events.has(name));
      events.set(name, fn);
      return {remove: () => events.delete(name)};
    },
  }, 'ios');
  const send = (name, height, screenY = window.height - height) =>
    events.get(name)?.({endCoordinates: {height, screenY, width: window.width, screenX: 0}});
  return {...sample, events, send};
}

test('iOSで入力中にキーボードの高さだけが変わっても入力欄と下書きを保つ', async t => {
  const {ui, register, launch, send, events} = keyboardScreen(t);
  register(await import('../generated/app.mjs?keyboard-frame'));
  launch({rootTag: 1});
  const tag = ui.editor().tag;
  send('keyboardWillShow', 300);
  assert.equal(ui.root().props.maxHeight, 440);
  ui.type('図書');
  const finish = ui.pendingChange('図書館📚');
  send('keyboardDidChangeFrame', 290, 0);
  send('keyboardDidChangeFrame', 275, 740);
  send('keyboardDidChangeFrame', NaN, 320);
  assert.equal(ui.root().props.maxHeight, 440);
  send('keyboardDidChangeFrame', 420);
  assert.equal(ui.root().props.maxHeight, 320);
  assert.ok(!ui.title('マイタスク'));
  assert.equal(ui.editor().tag, tag);
  finish();
  assert.equal(ui.field(), '図書館📚');
  send('keyboardDidChangeFrame', 275);
  assert.equal(ui.root().props.maxHeight, 465);
  assert.ok(ui.title('マイタスク'));
  assert.equal(ui.editor().tag, tag);
  const stale = events.get('keyboardDidChangeFrame');
  events.get('keyboardWillHide')();
  send('keyboardDidChangeFrame', 275, 740);
  send('keyboardDidChangeFrame', 420);
  assert.equal(ui.root().props.maxHeight, null);
  assert.ok(ui.title('マイタスク'));
  launch({rootTag: 2});
  send('keyboardWillShow', 300);
  stale({endCoordinates: {height: 420, screenY: 320}});
  assert.equal(ui.root().props.maxHeight, 440);
  assert.ok(ui.title('マイタスク'));
});

test('iOSで既に表示中のキーボードに合わせ、再読み込み後も直近の高さを使う', async t => {
  const {ui, register, launch, send, events} = keyboardScreen(t, {height: 300, screenY: 440});
  register(await import('../generated/app.mjs?keyboard-first'));
  launch({rootTag: 1});
  assert.equal(ui.root().props.maxHeight, 440);
  ui.type('予約');
  send('keyboardDidChangeFrame', 420);
  register(await import('../generated/app.mjs?keyboard-refresh'));
  assert.equal(ui.root().props.maxHeight, 320);
  assert.ok(!ui.title('マイタスク'));
  assert.equal(ui.field(), '予約');
  events.get('keyboardWillHide')();
  register(await import('../generated/app.mjs?keyboard-closed'));
  assert.equal(ui.root().props.maxHeight, null);
  assert.ok(ui.title('マイタスク'));
  assert.equal(ui.field(), '予約');
});

function warnOnRefresh(t, error, reload) {
  const warn = t.mock.method(console, 'warn', () => {});
  // 再読み込みを中断させず、修正に必要な例外を開発者に伝える。
  reload();
  assert.equal(warn.mock.callCount(), 1);
  const [message, cause] = warn.mock.calls[0].arguments;
  assert.match(message, /kept the current screen/);
  assert.equal(cause, error);
  warn.mock.restore();
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で再読み込み中に復元が例外を返しても、元の下書きを編集して保存できる', async t => {
    const {ui, register, launch} = registeredScreen(t, null, null, null, platform);
    const writes = [];
    const storage = {
      key: 'tasks', read: () => writes.at(-1),
      write: data => writes.push(data), onError: assert.fail,
    };
    const options = {images: {empty: 42}};
    register(await import('../generated/app.mjs?working-' + platform), storage, options);
    launch({rootTag: 1});
    ui.type('図書館📚');
    const bad = await import('../generated/app.mjs?broken-' + platform);
    const failure = new Error('下書きを復元できません');
    warnOnRefresh(t, failure, () => register({...bad, oxide_restore() { throw failure; }}, {
      ...storage, write: assert.fail,
    }));
    ui.type('図書館📚へ返却');
    ui.submit();
    assert.deepEqual(writes.map(JSON.parse), [[{title: '図書館📚へ返却', done: false}]]);
    ui.tap('削除');
    assert.ok(ui.image());
    ui.type('次の予定');
    register(await import('../generated/app.mjs?fixed-' + platform), storage, options);
    assert.equal(ui.field(), '次の予定');
    ui.submit();
    assert.deepEqual(JSON.parse(writes.at(-1)), [{title: '次の予定', done: false}]);
  });
}

test('再読み込みが中断しても元の保存先に書き込みを再試行する', async t => {
  const {ui, register, launch, stateListener} = registeredScreen(t);
  const writes = [];
  const errors = [];
  let blocked = true;
  const storage = {
    key: 'tasks', read: () => writes.at(-1),
    write(data) {
      if (blocked) throw new Error('保存できません');
      writes.push(data);
    },
    onError: key => errors.push(key),
  };
  register(await import('../generated/app.mjs?pending-first'), storage);
  launch({rootTag: 1});
  ui.type('明日');
  ui.submit();
  assert.deepEqual(errors, ['write']);
  const bad = await import('../generated/app.mjs?pending-bad');
  const failure = new Error('復元に失敗');
  warnOnRefresh(t, failure, () => register({...bad, oxide_restore() { throw failure; }}, {
    ...storage, write: assert.fail,
  }));
  blocked = false;
  stateListener()('background');
  assert.deepEqual(writes.map(JSON.parse), [[{title: '明日', done: false}]]);
  assert.deepEqual(errors, ['write']);
});

test('再読み込みで配色の準備に失敗しても元の画面への通知を続ける', async t => {
  const {ui, register, launch} = registeredScreen(t, {
    getColorScheme: () => 'light', addChangeListener: () => ({remove() {}}),
  });
  const events = [];
  register(await import('../generated/app.mjs?early-first'), undefined, {
    images: {empty: 42},
    subscribe() {
      events.push('接続');
      return () => events.push('解除');
    },
  });
  launch({rootTag: 1});
  const bad = await import('../generated/app.mjs?early-bad');
  const failure = new Error('配色を取得できません');
  warnOnRefresh(t, failure, () => register({...bad, oxide_event() { throw failure; }}));
  assert.equal(events.at(-1), '接続');
  ui.type('今日');
  ui.submit();
  ui.tap('削除');
  assert.ok(ui.image());
  register(await import('../generated/app.mjs?early-fixed'));
  assert.equal(events.at(-1), '解除');
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で画像の取得が例外を返しても別の保存先の内容を書き戻さない', async t => {
    const {ui, register, launch} = registeredScreen(t, null, null, null, platform);
    const app = await import('../generated/app.mjs?lookup-' + platform);
    const writes = [];
    const storage = {
      key: '予定', read: () => writes.at(-1) ?? null,
      write: data => writes.push(data), onError: assert.fail,
    };
    register(app, storage, {images: {empty: 42}});
    launch({rootTag: 1});
    ui.type('約束');
    ui.submit();
    ui.type('買い物📚');
    const first = ui.editor();
    const failure = new Error('画像の準備に失敗');
    warnOnRefresh(t, failure, () => register(app, {
      key: '別の保存先', read: () => '[]', write: assert.fail, onError: assert.fail,
    }, {images() { throw failure; }}));
    assert.equal(ui.field(), '買い物📚');
    assert.equal(ui.editor().tag, first.tag);
    ui.type('買い物📚靴');
    ui.submit();
    assert.deepEqual(writes.map(JSON.parse), [
      [{title: '約束', done: false}],
      [{title: '買い物📚靴', done: false}, {title: '約束', done: false}],
    ]);
    register(app, {
      key: '別の保存先', read: () => '[{"title":"庭仕事","done":false}]',
      write: assert.fail, onError: assert.fail,
    });
    assert.ok(ui.title('庭仕事'));
    assert.ok(!ui.title('約束'));
    assert.equal(ui.field(), '');
  });

  test(platform + 'で画像の再読み込みに失敗した後も同じ欄で編集して保存する', async t => {
    const {ui, register, launch} = registeredScreen(t, null, null, null, platform);
    const app = await import('../generated/app.mjs?load-image-' + platform);
    const writes = [];
    const storage = {
      key: '買い物', read: () => writes.at(-1) ?? null,
      write: data => writes.push(data), onError: assert.fail,
    };
    register(app, storage, {images: {empty: 42}});
    launch({rootTag: 1});
    ui.type('手紙');
    const tag = ui.editor().tag;
    const failure = new Error('画像を取得できません');
    warnOnRefresh(t, failure, () => register(app, storage, {images() { throw failure; }}));
    assert.equal(ui.field(), '手紙');
    assert.equal(ui.editor().tag, tag);
    ui.type('手紙を出す');
    ui.tap('追加');
    assert.deepEqual(writes.map(JSON.parse), [[{title: '手紙を出す', done: false}]]);
    assert.ok(ui.title('手紙を出す'));
    assert.equal(ui.editor().tag, tag);
    ui.tap('削除');
    assert.ok(ui.image());
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で追加ボタンを押したまま指を滑らせても、未確定の入力を保存に回さない', async () => {
    const module = await import('../generated/app.mjs?swipe-' + platform);
    let conversions = 0;
    const writes = [];
    const ui = open({
      ...module,
      oxide_store() { conversions++; return module.oxide_store(); },
    }, {
      read: () => null,
      write: json => writes.push(JSON.parse(json)),
      onError: assert.fail,
    }, platform);
    ui.type('図書館📚');
    const before = conversions;
    ui.press('追加')(false, 11);
    assert.equal(conversions, before);
    assert.deepEqual(writes, []);
    assert.equal(ui.field(), '図書館📚');
    ui.press('追加')(false, 10);
    assert.deepEqual(writes, [[{title: '図書館📚', done: false}]]);
    assert.equal(ui.field(), '');
  });

  test(platform + 'で保存できなかったタスクと次の下書きをタップの取り消し後も区別する', async () => {
    const module = await import('../generated/app.mjs?retry-swipe-' + platform);
    let conversions = 0;
    let writable = false;
    const writes = [];
    const errors = [];
    const ui = open({
      ...module,
      oxide_store() { conversions++; return module.oxide_store(); },
    }, {
      read: () => null,
      write(json) {
        if (!writable) throw new Error('空き容量不足');
        writes.push(JSON.parse(json));
      },
      onError: action => errors.push(action),
    }, platform);
    ui.type('返却');
    ui.tap('追加');
    ui.type('次の下書き');
    assert.deepEqual(errors, ['write']);
    assert.deepEqual(writes, []);
    const before = conversions;
    writable = true;
    ui.press('追加')(false, 11);
    assert.equal(conversions, before);
    assert.deepEqual(writes, [[{title: '返却', done: false}]]);
    assert.equal(ui.field(), '次の下書き');
  });
}
