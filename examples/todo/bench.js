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
  let nodes = 0;
  let scroll;
  let next;
  let lastRow;
  let bytes = 0;
  let toggle;
  const writes = [];
  const renderer = createRenderer((...args) => session.dispatch(...args), {
    createNode(tag, name, root, props, handle) {
      nodes++;
      if (name === 'RCTScrollView') scroll = handle;
      if (props.accessibilityLabel === '次のページ') next = handle;
      if (props.editable) field = handle;
      if (props.accessibilityRole === 'checkbox') {
        rows++;
        lastRow = props.accessibilityLabel;
        if (props.accessibilityLabel === '予約する本📚 99を完了') toggle = handle;
      }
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
  (changes, reset) => {
    bytes += changes.length * Float64Array.BYTES_PER_ELEMENT;
    renderer.render(1, changes, reset);
  });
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
  nodes = bytes = 0;
  emit(toggle, 'topClick', {});
  assert.deepEqual(JSON.parse(writes[5])[0], {title: '予約する本📚 99', done: true});
  const edits = {
    tasks: count, initialRows, edits: times.length, conversions,
    'edit p50 (µs)': times[49].toFixed(2), 'edit p95 (µs)': times[94].toFixed(2),
    'submit p50 (ms)': submits[2].toFixed(2),
    'toggle (bytes)': bytes, 'toggle (new nodes)': nodes,
  };
  session.start();
  nodes = bytes = stores = rows = 0;
  const elapsed = [];
  let pageRows = initialRows;
  for (let shown = initialRows; shown < count; shown += initialRows) {
    const height = pageRows * 64;
    const start = performance.now();
    if (pageRows === 100) {
      emit(next, 'topClick', {});
      pageRows = initialRows;
    } else {
      emit(scroll, 'topScroll', {
        contentOffset: {y: height - 450}, contentSize: {height}, layoutMeasurement: {height: 300},
      });
      pageRows += initialRows;
    }
    assert.equal(lastRow, '図書館で本を借りる📚 ' + (Math.min(shown + initialRows, count) - 1) + 'を完了');
    elapsed.push(performance.now() - start);
  }
  if (count) assert.equal(lastRow, '図書館で本を借りる📚 ' + (count - 1) + 'を完了');
  assert.equal(stores, 0);
  assert.equal(writes.length, 6);
  elapsed.sort((a, b) => a - b);
  return {edits, pages: {
    tasks: count, pages: elapsed.length, rows, nodes, bytes,
    'p50 (ms)': (elapsed[Math.floor(elapsed.length / 2)] ?? 0).toFixed(2),
    'p95 (ms)': (elapsed[Math.floor(elapsed.length * 0.95)] ?? 0).toFixed(2),
  }};
}

console.log('Node, edits, submissions and toggles through converted Rust, native views mocked');
const results = [0, 50, 200, 1000, 2500].map(measure);
console.table(results.map(result => result.edits));
console.log('Scroll and turn pages to the end, totals after the first batch');
console.table(results.map(result => result.pages));
