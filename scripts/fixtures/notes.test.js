'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');
const {createSession} = require('oxide-native/src/session');

for (const platform of ['android', 'ios']) {
  test(platform + 'で画面の再作成中にメモを読めなくても、空行と追記を残して保存を再開する', async () => {
    const note = {title: '図書館', body: '月曜 📚\n\n返却'};
    const writes = [];
    const errors = [];
    let emit;
    let body;
    const storage = {
      key: 'note',
      saveOnEdit: true,
      read: () => JSON.stringify(note),
      write: json => writes.push(JSON.parse(json)),
      onError: action => errors.push(action),
    };
    const app = converted(await import('../generated/app.mjs?remount-' + platform));
    const renderer = createRenderer((...args) => session.dispatch(...args), {
      createNode(tag, name, root, props, handle) {
        if (props.editable && props.multiline) body = handle;
        return {tag, handle};
      },
      registerEventHandler(handler) { emit = handler; },
      appendChild() {},
      completeRoot() {},
    }, platform);
    const session = createSession(app, storage, changes => renderer.render(1, changes, true));
    session.start();
    const read = storage.read;
    storage.read = () => { throw new Error('端末が使用中です'); };
    body = null;
    session.start();
    assert.equal(body.value, note.body);
    const text = note.body + '\n金曜 予約';
    emit(body, 'topChange', {text, eventCount: body.eventCount + 1});
    assert.deepEqual(writes, []);
    storage.read = read;
    session.retry();
    session.retry();
    assert.deepEqual(writes, [{...note, body: text}]);
    assert.deepEqual(errors, ['read']);
  });

  test(platform + 'のメモに空行や絵文字を入力し、読む画面から再起動して続きを書く', async () => {
    const fields = new Map();
    const writes = [];
    const requests = [];
    const paragraphs = [];
    let emit;
    const buttons = new Map();
    let session;
    let focus;
    const fabric = {
      createNode(tag, name, root, props, handle) {
        if (name === 'RCTText' && (props.numberOfLines || props.selectable)) paragraphs.push(handle);
        if (props.editable) fields.set(props.accessibilityLabel ?? props.placeholder, handle);
        if (props.accessibilityRole === 'button') buttons.set(props.accessibilityLabel, handle);
        return {tag, handle};
      },
      registerEventHandler(handler) { emit = handler; },
      appendChild() {},
      cloneNodeWithNewProps(node) { return node; },
      cloneNodeWithNewChildren(node) { return node; },
      dispatchCommand(node, command) {
        if (command === 'focus') focus = node.handle;
        assert.notEqual(command, 'setTextAndSelection');
      },
      completeRoot() {},
    };
    const storage = {
      saveOnEdit: true,
      read: () => writes.at(-1),
      write: json => writes.push(json),
      onError(action, err) { throw err; },
    };
    async function open() {
      fields.clear();
      buttons.clear();
      const app = converted(await import('../generated/app.mjs?' + platform + writes.length));
      app.event(0, 12, 1, 0);
      const renderer = createRenderer((...args) => session.dispatch(...args), fabric, platform);
      session = createSession(app, storage, changes => renderer.render(1, changes),
        command => requests.push(command));
      session.start();
    }
    function type(label, text) {
      const field = fields.get(label);
      emit(field, 'topChange', {text, eventCount: field.eventCount + 1});
    }

    await open();
    assert.equal(writes.length, 0);
    assert.equal(buttons.get('Read').props.accessibilityState.disabled, true);
    type('Title', '図書館');
    emit(fields.get('Title'), 'topSubmitEditing', {text: '図書館', eventCount: 1});
    const body = fields.get('Body');
    assert.equal(focus, body);
    assert.equal(body.props.multiline, true);
    assert.equal(body.props.submitBehavior, 'newline');
    const lines = '月曜 📚\n\n金曜日\n返却\n予約\n受取\n';
    for (const value of ['月曜', '月曜 📚\n', lines]) type('Body', value);
    assert.equal(body.value, lines);
    assert.equal(writes.length, 4);
    assert.deepEqual(JSON.parse(writes.at(-1)), {title: '図書館', body: lines});
    const tap = {identifier: 1, pageX: 12, pageY: 30};
    function press(label) {
      const button = buttons.get(label);
      emit(button, 'topTouchStart', tap);
      emit(button, 'topTouchEnd', tap);
    }
    const read = buttons.get('Read');
    emit(read, 'topTouchStart', tap);
    type('Body', lines + '書店');
    emit(read, 'topTouchEnd', tap);
    assert.ok(buttons.has('Edit'));
    const [title, paragraph] = paragraphs;
    assert.equal(title.props.accessibilityRole, 'header');
    assert.ok(!paragraph.props.accessibilityRole);
    assert.equal(title.props.numberOfLines, 2);
    assert.equal(paragraph.props.selectable, true);
    assert.equal(paragraph.children[0].props.text, lines + '書店');
    assert.ok(!paragraph.props.numberOfLines);
    assert.equal(paragraphs.length, 2);
    press('Clear note');
    assert.deepEqual(requests, ['confirm-clear']);
    session.dispatch(0, 4, 'cancel');
    assert.equal(writes.length, 5);
    await open();
    assert.equal(fields.get('Title').value, '図書館');
    assert.equal(fields.get('Body').value, lines + '書店');
    assert.equal(writes.length, 5);
    type('Body', lines + '書店で購入');
    assert.equal(JSON.parse(writes.at(-1)).body, lines + '書店で購入');
    session.dispatch(0, 4, 'clear');
    assert.equal(writes.length, 6);
    press('Read');
    press('Clear note');
    assert.deepEqual(requests, ['confirm-clear', 'confirm-clear']);
    assert.equal(writes.length, 6);
    session.dispatch(0, 4, 'clear');
    assert.equal(writes.length, 7);
    assert.deepEqual(JSON.parse(writes.at(-1)), {title: '', body: ''});
    await open();
    assert.equal(fields.get('Title').value, '');
    assert.equal(fields.get('Body').value, '');
    assert.equal(buttons.get('Read').props.accessibilityState.disabled, true);
  });
}
