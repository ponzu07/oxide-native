'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');
const {WINDOW, KEYBOARD} = require('oxide-native/src/protocol');
const {createSession} = require('oxide-native/src/session');

async function open(platform, storage, name) {
  let frame;
  let emit;
  const commands = [];
  const fabric = {
    createNode(tag, type, root, props, handle) {
      return {tag, props, handle, children: []};
    },
    appendChild(parent, child) { parent.children.push(child); },
    cloneNodeWithNewProps(node, props) {
      return {...node, props: {...node.props, ...props}};
    },
    cloneNodeWithNewChildren(node, children) { return {...node, children}; },
    completeRoot(tag, [root]) { frame = root; },
    registerEventHandler(handler) { emit = handler; },
    dispatchCommand(node, command) {
      if (command === 'focus') commands.push(node.tag);
    },
  };
  const renderer = createRenderer((...args) => session.dispatch(...args), fabric, platform);
  const app = converted(await import(`../generated/app.mjs?${platform}-${name}`));
  const session = createSession(app, storage, changes => renderer.render(1, changes));
  session.start();
  const nodes = node => [node, ...node.children.flatMap(nodes)];
  const editor = () => nodes(frame).find(node => node.props.editable);
  const control = label => {
    const button = nodes(frame).find(node => node.props.accessibilityRole &&
      node.props.accessibilityLabel === label);
    assert.ok(button, label);
    return button;
  };
  return {
    editor, control, commands,
    headings() {
      return nodes(frame).filter(n => n.props.accessibilityRole === 'header').map(n => n.children[0].props.text);
    },
    editorButtons() {
      const row = nodes(frame).find(n => n.children.includes(editor()));
      return row.children.filter(n => n.props.accessibilityRole === 'button').map(n => n.props.accessibilityLabel);
    },
    hasText(value) {
      return nodes(frame).some(n => n.props.text === value);
    },
    resize(width, height, scale, keyboard) {
      session.dispatch(scale * 1000, WINDOW, width, height);
      session.dispatch(0, KEYBOARD, keyboard, 0);
    },
    tap(label) {
      emit(control(label).handle, platform === 'ios' ? 'topAccessibilityTap' : 'topClick', {});
    },
    type(text) {
      const {handle} = editor();
      emit(handle, 'topChange', {text, eventCount: handle.eventCount + 1});
    },
    submit() {
      const {handle} = editor();
      emit(handle, 'topSubmitEditing', {text: handle.value, eventCount: handle.eventCount});
    },
  };
}

for (const platform of ['android', 'ios']) {
  test(platform + 'でタスクの再編集、削除の取り消し、再起動を行い、確定した内容だけを復元する', async () => {
    const writes = [];
    const storage = {read: () => writes.at(-1), write: data => writes.push(data), onError: assert.fail};
    const ui = await open(platform, storage, 'first');
    assert.ok(!ui.editor().props.autoFocus);
    ui.type('　');
    ui.submit();
    assert.equal(ui.control('Add').props.accessibilityState.disabled, true);
    assert.equal(writes.length, 0);
    assert.deepEqual(ui.headings(), ['Tasks']);
    assert.ok(ui.hasText('No tasks yet'));
    assert.ok(!ui.hasText('0 of 0 done'));
    ui.type(' 本を返す📚 ');
    ui.submit();
    assert.equal(ui.editor().handle.value, '');
    assert.ok(ui.hasText('0 of 1 done'));
    ui.tap('Complete 本を返す📚');
    assert.ok(ui.hasText('1 of 1 done'));
    assert.equal(ui.control('Complete 本を返す📚').props.accessibilityState.checked, true);
    ui.type('買い物');
    const draft = ui.editor().tag;
    ui.resize(800, 410, 1, 240);
    assert.ok(!ui.hasText('Tasks'));
    assert.ok(!ui.hasText('1 of 1 done'));
    assert.deepEqual(ui.headings(), []);
    ui.resize(410, 800, 2, 0);
    assert.ok(!ui.hasText('Tasks'));
    ui.resize(410, 800, 1, 0);
    assert.ok(ui.hasText('1 of 1 done'));
    assert.equal(ui.editor().tag, draft);
    assert.equal(ui.editor().handle.value, '買い物');
    ui.tap('Edit 本を返す📚');
    assert.ok(ui.editor().props.autoFocus || ui.commands.at(-1) === ui.editor().tag);
    assert.deepEqual(ui.headings(), ['Edit task']);
    ui.type('未確定');
    const selected = ui.editor().tag;
    assert.deepEqual(ui.editorButtons(), ['Save']);
    ui.resize(710, 320, 2, 210);
    assert.deepEqual(ui.editorButtons(), ['Save', 'Cancel', 'Delete']);
    for (const label of ui.editorButtons()) {
      assert.ok(ui.control(label).props.padding >= 12, label + 'の左右の余白');
    }
    assert.equal(ui.editor().tag, selected);
    ui.type('未確定📚');
    ui.resize(320, 710, 2, 390);
    assert.deepEqual(ui.editorButtons(), ['Save']);
    assert.equal(ui.editor().tag, selected);
    assert.equal(ui.editor().handle.value, '未確定📚');
    ui.tap('Cancel');
    assert.equal(ui.editor().handle.value, '買い物');
    assert.equal(writes.length, 2);
    ui.tap('Edit 本を返す📚');
    ui.type('図書館📚');
    ui.resize(800, 410, 1, 262);
    assert.deepEqual(ui.editorButtons(), ['Save', 'Cancel', 'Delete']);
    ui.tap('Save');
    assert.equal(ui.editor().handle.value, '買い物');
    ui.tap('Edit 図書館📚');
    ui.tap('Delete');
    assert.deepEqual(JSON.parse(writes.at(-1)), []);
    ui.tap('Restore 図書館📚');
    ui.tap('Edit 図書館📚');
    ui.type('まだ編集中');
    assert.deepEqual(JSON.parse(writes.at(-1)), [{title: '図書館📚', done: true}]);
    assert.equal(writes.length, 5);
    const restored = await open(platform, storage, 'restart');
    assert.equal(restored.editor().handle.value, '');
    assert.ok(restored.hasText('1 of 1 done'));
    assert.equal(restored.control('Complete 図書館📚').props.accessibilityState.checked, true);
    assert.equal(writes.length, 5);
  });
}
