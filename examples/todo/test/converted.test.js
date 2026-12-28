'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createSession} = require('oxide-native/src/session');
const {createRenderer} = require('oxide-native/src/fabric');

// 変換したRustの画面を実際に中継に渡し、表示中の要素を操作する。
function open(module, storage) {
  let frame;
  let emit;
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
    dispatchCommand() {},
  };
  const renderer = createRenderer((...event) => session.dispatch(...event), fabric);
  const session = createSession(converted(module), storage, changes => renderer.render(1, changes));
  session.start();
  const nodes = (node) => [node, ...node.children.flatMap(nodes)];
  return {
    tap(label) {
      const button = nodes(frame).find(n => n.props.accessibilityLabel === label);
      assert.ok(button, label);
      emit(button.handle, 'topClick', {});
    },
    type(text) {
      const field = nodes(frame).find(n => n.name === 'AndroidTextInput');
      emit(field.handle, 'topChange', {text, eventCount: field.handle.eventCount + 1});
    },
    field: () => nodes(frame).find(n => n.name === 'AndroidTextInput').handle.value,
    labels: () => nodes(frame).filter(n => n.name === 'RCTRawText').map(n => n.props.text),
    replace: module => session.replace(converted(module)),
  };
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
