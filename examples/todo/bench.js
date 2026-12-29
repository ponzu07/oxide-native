'use strict';

const assert = require('node:assert/strict');
const {converted} = require('oxide-native/src/converted');
const {createRenderer} = require('oxide-native/src/fabric');
const {createSession} = require('oxide-native/src/session');

function measure(count) {
  const data = JSON.stringify(Array.from({length: count}, (_, i) => ({
    title: '図書館で本を借りる📚 ' + i, done: i % 3 === 0,
  })));
  let field;
  let emit;
  let stores = 0;
  let rows = 0;
  const writes = [];
  const renderer = createRenderer((...args) => session.dispatch(...args), {
    createNode(tag, name, root, props, handle) {
      if (props.editable) field = handle;
      if (props.accessibilityLabel === '編集') rows++;
      return {tag};
    },
    cloneNodeWithNewProps(node) { return node; },
    cloneNodeWithNewChildren(node) { return node; },
    registerEventHandler(fn) { emit = fn; },
    appendChild() {},
    completeRoot() {},
    dispatchCommand() {},
  });
  const app = converted(require('./generated/app.mjs'));
  const session = createSession({
    ...app,
    store() { stores++; return app.store(); },
  }, {read: () => data, write: json => writes.push(json), onError: assert.fail},
  (changes, reset) => renderer.render(1, changes, reset));
  session.start();
  const initialRows = rows;
  const edit = i => emit(field, 'topChange', {text: '予約する本📚 ' + i, eventCount: field.eventCount + 1});
  for (let i = 0; i < 20; i++) edit(i);
  stores = 0;
  const times = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    edit(i);
    times.push((performance.now() - start) * 1000);
  }
  assert.equal(field.value, '予約する本📚 99');
  assert.equal(app.store(), data);
  assert.equal(writes.length, 0);
  const conversions = stores;
  const submits = [];
  for (let i = 0; i < 5; i++) {
    if (i) {
      session.start();
      edit(99);
    }
    const start = performance.now();
    emit(field, 'topSubmitEditing', {text: field.value});
    submits.push(performance.now() - start);
    assert.equal(writes.length, i + 1);
    const [added, ...previous] = JSON.parse(writes[i]);
    assert.deepEqual(added, {title: '予約する本📚 99', done: false});
    assert.equal(JSON.stringify(previous), data);
  }
  times.sort((a, b) => a - b);
  submits.sort((a, b) => a - b);
  return {
    tasks: count, initialRows, edits: times.length, conversions,
    'edit p50 (µs)': times[49].toFixed(2), 'edit p95 (µs)': times[94].toFixed(2),
    'submit p50 (ms)': submits[2].toFixed(2),
  };
}

console.log('Node, edits and submissions through converted Rust, native views mocked');
console.table([0, 50, 200, 1000, 2500].map(measure));
