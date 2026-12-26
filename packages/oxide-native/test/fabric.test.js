'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createRenderer} = require('../src/fabric');

function sample() {
  const frames = [];
  const events = [];
  const commands = [];
  const clones = [];
  const fabric = {
    createNode(tag, name, rootTag, props, handle) {
      assert.equal(tag % 2, 0);
      assert.equal(rootTag, 11);
      return {tag, name, props, handle, children: []};
    },
    appendChild(parent, child) {
      parent.children.push(child);
    },
    cloneNodeWithNewProps(node, props) {
      return {...node, props: {...node.props, ...props}};
    },
    cloneNodeWithNewChildren(node, children) {
      clones.push(node);
      return {...node, children};
    },
    completeRoot(tag, children) {
      assert.equal(tag, 11);
      assert.equal(children.length, 1);
      frames.push(children[0]);
    },
    registerEventHandler(handler) {
      fabric.emit = handler;
    },
    dispatchCommand(node, command, args) {
      commands.push([node, command, args]);
    },
  };
  const {render} = createRenderer((...args) => events.push(args), fabric);
  return {frames, events, commands, clones, fabric, render: (changes) => render(11, changes)};
}

const initial = new Float64Array([
  1,
  1, 1, 24, 0, 16, 2,
    3, 2, 0, 0, 48, 1, 48,
    2, 3, 0, 12, 16, 2,
      4, 4, 0, 0, 16, 1, 45,
      4, 5, 0, 0, 16, 1, 43,
]);

test('カウンターを描画し、変化がないときは画面に反映しない', () => {
  const {render, frames} = sample();
  render(initial);
  render([]);
  assert.equal(frames.length, 1);
  const [column] = frames[0].children;
  assert.equal(column.props.padding, 24);
  const [label, row] = column.children;
  assert.equal(label.name, 'RCTText');
  assert.equal(label.props.fontSize, 48);
  assert.equal(label.children[0].name, 'RCTRawText');
  assert.equal(label.children[0].props.text, '0');
  assert.equal(row.props.flexDirection, 'row');
  assert.equal(row.props.gap, 12);
  assert.deepEqual(row.children.map((b) => b.props.accessibilityLabel), ['-', '+']);
  render([2, 2, 2, 49, 48]);
  const [nextLabel, nextRow] = frames[1].children[0].children;
  assert.equal(nextLabel.children[0].props.text, '10');
  assert.equal(label.children[0].props.text, '0');
  assert.equal(nextRow, row);
});

test('複数の文字変更を1回で反映し、共通の親を再利用する', () => {
  const {render, frames, clones} = sample();
  render([1, 1, 1, 0, 0, 16, 2, 3, 2, 0, 0, 16, 0, 3, 3, 0, 0, 16, 1, 65]);
  render([2, 2, 2, 0x65e5, 0x1f4bb, 2, 3, 0]);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[1].children[0].children.map((x) => x.children[0].props.text), ['日💻', '']);
  assert.equal(clones.filter((x) => x === frames[0].children[0]).length, 1);
});

test('同じ指の座標をRustに渡し、波紋にはボタン内の座標を使う', () => {
  const {render, frames, fabric, events, commands} = sample();
  render(initial);
  const button = frames[0].children[0].children[1].children[1];
  assert.equal(button.props.pointerEvents, 'box-only');
  assert.equal(button.props.nativeForegroundAndroid.type, 'RippleAndroid');
  const touch = {identifier: 0, locationX: 7, locationY: 8, pageX: 107, pageY: 208};
  fabric.emit(button.handle, 'topTouchStart', touch);
  fabric.emit(button.handle, 'topTouchStart', {...touch, identifier: 1});
  fabric.emit(button.handle, 'topTouchEnd', {...touch, identifier: 1});
  fabric.emit(button.handle, 'topTouchMove', {...touch, locationX: 8, pageX: 108});
  fabric.emit(button.handle, 'topTouchCancel', touch);
  fabric.emit(button.handle, 'topTouchStart', touch);
  fabric.emit(button.handle, 'topTouchEnd', touch);
  fabric.emit(button.handle, 'topClick', {pointerType: 'touch'});
  assert.deepEqual(events, [
    [5, 0, 107, 208], [5, 1, 108, 208], [5, 3, 107, 208],
    [5, 0, 107, 208], [5, 2, 107, 208],
  ]);
  assert.deepEqual(commands.slice(0, 4), [
    [button, 'hotspotUpdate', [7, 8]], [button, 'setPressed', [true]],
    [button, 'hotspotUpdate', [8, 8]], [button, 'setPressed', [false]],
  ]);
});

test('画面を作り直すと古いボタンの操作を無視する', () => {
  const {render, frames, fabric, events} = sample();
  render(initial);
  render(initial);
  for (const frame of frames) {
    fabric.emit(frame.children[0].children[1].children[0].handle, 'topClick', {});
  }
  assert.deepEqual(events, [[4, 0, 0, 0], [4, 2, 0, 0]]);
});
