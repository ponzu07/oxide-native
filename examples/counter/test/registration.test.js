'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

test('再読み込み後の画面は新しいコードを使い、閉じた画面の通知を無視する', async t => {
  let launch;
  let emit;
  let frame;
  const listeners = new Map();
  const rn = require.resolve('react-native');
  const previous = require.cache[rn];
  t.after(() => {
    if (previous) require.cache[rn] = previous;
    else delete require.cache[rn];
    delete globalThis.__DEV__;
    delete globalThis.nativeFabricUIManager;
  });
  require.cache[rn] = {loaded: true, exports: {
    AppRegistry: {registerRunnable(name, run) { assert.equal(name, 'main'); launch = run; }},
    AppState: {addEventListener(name, fn) {
      assert.equal(name, 'change');
      assert.ok(!listeners.has(name));
      listeners.set(name, fn);
      return {remove: () => listeners.delete(name)};
    }},
    Keyboard: {addListener(name, fn) {
      assert.ok(!listeners.has(name));
      listeners.set(name, fn);
      return {remove: () => listeners.delete(name)};
    }},
    Platform: {OS: 'ios'},
  }};
  globalThis.__DEV__ = true;
  globalThis.nativeFabricUIManager = {
    createNode: (tag, name, rootTag, props, handle) => ({tag, rootTag, props, handle, children: []}),
    appendChild(parent, child) { parent.children.push(child); },
    cloneNodeWithNewProps: (node, props) => ({...node, props: {...node.props, ...props}}),
    cloneNodeWithNewChildren: (node, children) => ({...node, children}),
    registerEventHandler(handler) { emit = handler; },
    completeRoot(tag, [root]) { assert.equal(root.rootTag, tag); frame = root; },
  };
  const {register} = require('oxide-native');
  const starts = [];
  async function install(version) {
    const app = await import('../generated/app.mjs?' + version);
    register({...app, oxide_start() { starts.push(version); return app.oxide_start(); }});
  }
  const button = () => frame.children[0].children[1].children[1].handle;
  const value = () => frame.children[0].children[0].children[0].props.text;
  await install('v1');
  launch({rootTag: 11});
  emit(button(), 'topAccessibilityTap', {});
  await install('v2');
  launch({rootTag: 11});
  assert.equal(value(), '1');
  assert.deepEqual(starts, ['v1']);
  const staleButton = button();
  const staleHandler = emit;
  const oldKeyboard = listeners.get('keyboardWillShow');
  launch({rootTag: 21});
  assert.deepEqual(starts, ['v1', 'v2']);
  assert.equal(value(), '0');
  staleHandler(staleButton, 'topAccessibilityTap', {});
  oldKeyboard({endCoordinates: {screenY: 240}});
  assert.equal(frame.rootTag, 21);
  assert.equal(value(), '0');
  emit(button(), 'topAccessibilityTap', {});
  assert.equal(value(), '1');
  listeners.get('keyboardWillShow')({endCoordinates: {screenY: 400}});
  assert.equal(frame.props.maxHeight, 400);
});
