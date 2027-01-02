'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createRenderer} = require('../src/fabric');

function sample(platform, update, resolveImage) {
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
  const {render, fitKeyboard} = createRenderer((...args) => {
    events.push(args);
    update?.(...args);
  }, fabric, platform, resolveImage);
  return {
    frames, events, commands, clones, fabric,
    render: (changes, themed = false) => render(11, changes, false, themed),
    fitKeyboard: height => fitKeyboard(11, height),
  };
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で行と列を切り替えても、離れた欄を再び選ばない', () => {
    const {render, frames, commands, fabric} = sample(platform);
    const layout = kind => {
      render([1, kind, 1, 0, 0, 16, 2,
        1925, 2, 0, 0, 16, 0, ...string('検索'),
        5, 3, 0, 0, 16, 0, ...string('メモ')]);
      return frames.at(-1).children[0].children;
    };
    const [search, memo] = layout(1);
    assert.equal(search.props.autoFocus, true);
    fabric.emit(search.handle, 'topFocus', {});
    fabric.emit(search.handle, 'topBlur', {});
    fabric.emit(memo.handle, 'topFocus', {});
    const [moved] = layout(2);
    assert.notEqual(moved.tag, search.tag);
    assert.ok(!moved.props.autoFocus);
    assert.deepEqual(commands, []);
  });

  test(platform + 'で新しく表示した欄のうち最初に指定した入力先だけを選ぶ', () => {
    const {render, frames, events, fabric, commands} = sample(platform);
    const first = [1920 + 960 + 305, 2, 0, 0, 16, 0, 0, ...string('商品検索')];
    const last = [1925, 3, 0, 0, 16, 0, ...string('メモ')];
    const draw = () => {
      render([1, 1, 1, 0, 0, 16, 2, ...first, ...last]);
      return frames.at(-1).children[0].children;
    };
    const [search, memo] = draw();
    assert.equal(search.props.autoFocus, true);
    assert.ok(!memo.props.autoFocus);
    assert.deepEqual(events, []);
    fabric.emit(search.handle, 'topFocus', {});
    fabric.emit(search.handle, 'topBlur', {});
    fabric.emit(memo.handle, 'topFocus', {});
    const [same, other] = draw();
    assert.equal(same.handle, search.handle);
    assert.equal(other.handle, memo.handle);
    assert.deepEqual(commands, []);
    assert.deepEqual(events, [[2, 14, 1, 0], [2, 14, 0, 0]]);
    for (const bad of [1921, 2045, 3005, 46085]) {
      assert.throws(() => render([1, bad, 1, 0, 0, 16, 0, 0]), /Unknown oxide-native view/);
    }
  });

  test(platform + 'で編集中の欄は切り替え時だけ選び、再描画や解除で入力先を変えない', () => {
    const {render, frames, events, fabric, commands, fitKeyboard} = sample(platform);
    const draw = editing => {
      render([1, editing ? 1925 : 5, 1, 0, 0, 16, ...string('本'), ...string(editing ? '編集' : '追加')]);
      return frames.at(-1).children[0];
    };
    const field = draw(false);
    assert.ok(!field.props.autoFocus);
    const send = fabric.dispatchCommand;
    fabric.dispatchCommand = (node, ...args) => {
      assert.equal(node, frames.at(-1).children[0]);
      send(node, ...args);
    };
    const edit = draw(true);
    assert.equal(edit.handle, field.handle);
    assert.deepEqual(commands, [[edit, 'focus', []]]);
    fabric.emit(edit.handle, 'topFocus', {});
    draw(false);
    draw(true);
    fitKeyboard(240);
    fabric.emit(edit.handle, 'topBlur', {});
    draw(true);
    assert.equal(commands.length, 1);
    draw(false);
    const again = draw(true);
    assert.deepEqual(commands, [[edit, 'focus', []], [again, 'focus', []]]);
    assert.deepEqual(events, []);
  });

  test(platform + 'で既存欄と追加欄に同時に指定しても要求は1件に限る', () => {
    const {render, frames, commands} = sample(platform);
    render([1, 1, 1, 0, 0, 16, 1, 5, 2, 0, 0, 16, 0, ...string('店名')]);
    const previous = frames.at(-1).children[0].children[0];
    const fields = [1, 1, 1, 0, 0, 16, 2,
      1925, 2, 0, 0, 16, 0, ...string('店名'),
      1980, 3, 0, 0, 16, 0, 0, ...string('メモ')];
    render(fields);
    const [name, memo] = frames.at(-1).children[0].children;
    assert.equal(name.handle, previous.handle);
    assert.ok(!memo.props.autoFocus);
    render(fields);
    assert.deepEqual(commands, [[name, 'focus', []]]);
  });

  test(platform + 'で入力中の配色変更は選択範囲を動かさず、iOSの既存の文字にも反映する', () => {
    const {render, frames, fabric, commands} = sample(platform);
    function draw(text, background) {
      render([
        1, 15, 1, 8, 0, 18, 0, 0, -1, background, 12, 0, 0,
          ...string(text), ...string('名前'),
      ]);
      return frames.at(-1).children[0];
    }
    const first = draw('', 0xffffffff);
    const edit = (text, eventCount) => fabric.emit(first.handle, 'topChange', {text, eventCount});
    edit('やまだ', 2);
    edit('やま', 1);
    const light = draw('やまだ', 0xffffffff);
    assert.equal(light.props.text, '');
    const dark = draw('やまだ', 0xff192d2d);
    assert.equal(dark.tag, first.tag);
    assert.notEqual(dark.props.color, first.props.color);
    const latest = item => [item.props.text, item.props.mostRecentEventCount];
    assert.deepEqual(latest(dark), platform === 'ios' ? ['やまだ', 2] : ['', 0]);
    edit('山田', 3);
    const back = draw('山田', 0xffffffff);
    assert.equal(back.tag, first.tag);
    assert.deepEqual(latest(back), platform === 'ios' ? ['山田', 3] : ['', 0]);
    assert.deepEqual(commands, []);
    draw('', 0xff192d2d);
    assert.deepEqual(commands.map(c => c.slice(1)), [['setTextAndSelection', [3, '', 0, 0]]]);
  });

  test(platform + 'で配色対応の画面の不透明な背景だけを余白まで延ばす', () => {
    const {render, frames} = sample(platform);
    const dark = 0xff102120;
    function draw(kind, color, style, expected, themed = true) {
      const body = kind === 14 ? string('追加') : [16, 72, 73].includes(kind) ? [1, 0] : [0];
      const data = [1, kind, 1, 16, 12, 16, 1, 2, -1, color, -1, 0, 0, ...body];
      assert.equal(render(data, themed), style);
      const root = frames.at(-1);
      assert.equal(root.props.backgroundColor, expected | 0);
      assert.equal(root.children[0].props.backgroundColor, color | 0);
    }
    draw(11, dark, 'dark-content', -1, false);
    for (const kind of [11, 12, 16, 72, 73]) {
      draw(kind, dark, 'light-content', dark);
      draw(kind, 0x80102120, 'dark-content', -1);
      draw(kind, 0xfff2f6f6, 'dark-content', 0xfff2f6f6);
    }
    draw(14, dark, 'dark-content', -1);
  });

  for (const locked of [false, true]) {
    const label = locked ? '編集を止めた欄' : '編集中の欄';
    test(platform + 'の' + label + 'で入力文字と入力例の既定色は背景と4.5以上のコントラスト比を保つ', () => {
      const {render, frames} = sample(platform);
      const luminance = color => {
        const [r, g, b] = [16, 8, 0].map(shift => {
          const n = ((color >> shift) & 255) / 255;
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      let tag;
      for (const [panel, field, visible] of [
        [0xffffffff, 0xff192d2d, 0xff192d2d],
        [0xff102120, -1, 0xff102120],
        [0xff000000, 0x80ffffff, 0xff808080],
        [0xffffffff, 0xd0000000, 0xff2f2f2f],
        [0xffffffff, 0xff757575, 0xff757575],
        [0xff192d2d, 0xffffffff, 0xffffffff],
      ]) {
        for (const ink of [0xffacebcd, -1]) {
          render([
            1, 11, 1, 16, 12, 16, 1, 2, -1, panel, -1, 0, 0, 1,
              locked ? 135 : 15, 2, 8, 0, 18, 0, 0, ink, field, 12, 0, 0,
                ...string(''), ...string('名前'),
          ]);
          const item = frames.at(-1).children[0].children[0];
          tag ??= item.tag;
          assert.equal(item.tag, tag);
          assert.equal(item.props.editable, !locked);
          assert.equal(item.props.opacity ?? 1, 1);
          const colors = [item.props.placeholderTextColor];
          if (ink === -1) colors.push(item.props.color);
          else assert.equal(item.props.color, ink | 0);
          for (const color of colors) {
            const a = luminance(color) + 0.05;
            const b = luminance(visible) + 0.05;
            assert.ok(Math.max(a, b) / Math.min(a, b) >= 4.5, visible.toString(16));
          }
        }
      }
    });
  }

  test(platform + 'で変化のない画像を使い回し、同じURIでも寸法や倍率が変われば更新する', () => {
    const source = {uri: 'file:///cache/front.png', scale: 2, width: 240, height: 180};
    const {render, frames} = sample(platform, undefined, () => ({...source}));
    const draw = (label = '表面') => {
      render([1, 64, 1, 0, 0, 16, 80, 60, ...string('front'), ...string(label)]);
      return frames.at(-1).children[0];
    };
    const first = draw();
    assert.equal(draw(), first);
    const next = draw('表');
    assert.equal(first.props.source, next.props.source);
    assert.equal(next.props.accessibilityLabel, '表');
    source.scale = 1;
    const scaled = draw();
    assert.equal(scaled.props.source[0].scale, 1);
    assert.equal(first.props.source[0].scale, 2);
    delete source.height;
    assert.equal(draw().props.source[0].height, undefined);
    source.width = 160;
    assert.equal(draw().props.source[0].width, 160);
    source.uri = 'file:///cache/back.png';
    assert.equal(draw().props.source[0].uri, source.uri);
  });

  test(platform + 'で画像の表示枠と読み上げ名を保ち、再読み込み時の差し替えを反映する', () => {
    let source = {uri: 'asset:/card.png', scale: 2, width: 240, height: 180};
    const {render, frames} = sample(platform, undefined, name => name === 'shop' ? source : null);
    const draw = (name, label) => {
      render([1, 64, 1, 0, 0, 16, 80, 60, ...string(name), ...string(label)]);
      return frames.at(-1).children[0];
    };
    const first = draw('shop', '店舗📚');
    assert.equal(first.name, 'RCTImageView');
    assert.equal(first.props.width, 80);
    assert.equal(first.props.height, 60);
    assert.equal(first.props.resizeMode, 'contain');
    assert.equal(first.props.accessible, true);
    assert.equal(first.props.accessibilityLabel, '店舗📚');
    assert.equal(first.props.accessibilityRole, 'image');
    assert.deepEqual(first.props.source, [source]);
    const decoration = draw('shop', '');
    assert.equal(first.tag, decoration.tag);
    assert.equal(decoration.props.accessible, false);
    assert.ok(!decoration.props.accessibilityLabel);
    source = {uri: 'file:///cache/updated.png', width: 120, height: 90};
    const changed = draw('shop', '写真');
    assert.deepEqual(changed.props.source, [source]);
    const missing = draw('other', '準備中');
    assert.equal(missing.name, 'RCTView');
    assert.equal(missing.props.width, 80);
    assert.equal(missing.props.height, 60);
    assert.equal(missing.props.accessibilityLabel, '準備中');
    assert.equal(missing.props.source, undefined);
    assert.equal(draw('shop', '写真').name, 'RCTImageView');
  });
}

function editingRows(platform, kind = 5, mixed = false) {
  const {render, frames, fabric, commands, events} = sample(platform);
  function show(...keys) {
    let id = 1;
    render([1, 1, id, 0, 0, 16, keys.length, ...keys.flatMap(key => [
      // キーのない見出しをまたぐ場合は、画面から外れた入力欄を選び直す。
      ...(mixed && key === 1 ? [2, ++id, 0, 0, 16, 1] : [63, ++id, 0, 0, 16, key, 1]),
      62, ++id, 0, 0, 16, 0, 1,
      kind, ++id, 0, 0, 16, ...string('本'), ...string('名前'),
    ])]);
    return frames.at(-1).children[0].children.map(row => row.children[0].children[0]);
  }
  const emit = (field, type, data = {}) => fabric.emit(field.handle, type, data);
  return {show, emit, commands, events};
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で行を前に移した直後に入力先が外れたら、元の欄に一度だけ戻す', () => {
    const {show, emit, commands, events} = editingRows(platform, 5, true);
    const [a, b] = show(1, 2);
    emit(b, 'topFocus');
    const [, kept] = show(0, 2, 1);
    assert.equal(kept.tag, b.tag);
    assert.deepEqual(commands, platform === 'ios' ? [[kept, 'focus', []]] : []);
    emit(b, 'topBlur');
    assert.deepEqual(commands, [[kept, 'focus', []]]);
    emit(a, 'topFocus');
    emit(a, 'topBlur');
    emit(b, 'topFocus');
    emit(b, 'topChange', {text: '本店', eventCount: 1});
    emit(b, 'topBlur');
    assert.equal(commands.length, 1);
    assert.deepEqual(events, [[7, 4, '本店']]);
  });

  test(platform + 'で入力欄の削除や先頭への追加だけではキーボードを開き直さない', () => {
    const {show, emit, commands} = editingRows(platform);
    const [, b] = show(1, 2);
    for (const order of [[0, 1, 2], [1, 2], [2], [1, 2], [1]]) {
      emit(b, 'topFocus');
      show(...order);
      emit(b, 'topBlur');
    }
    show(2, 1);
    emit(b, 'topBlur');
    assert.deepEqual(commands, []);
  });

  test(platform + 'で行を移した後に別の欄を選んだら入力先を戻さない', t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    for (const action of ['touch', 'edit', 'other', 'timeout', 'remove']) {
      const {show, emit, commands} = editingRows(platform, 5, true);
      const [a, b] = show(1, 2);
      emit(b, 'topFocus');
      const [kept] = show(2, 1);
      assert.deepEqual(commands.splice(0), platform === 'ios' ? [[kept, 'focus', []]] : []);
      if (action === 'touch') emit(a, 'topTouchStart');
      if (action === 'edit') emit(b, 'topChange', {text: '本店', eventCount: 1});
      if (action === 'other') emit(a, 'topFocus');
      if (action === 'timeout') t.mock.timers.tick(1000);
      if (action === 'remove') show(1);
      emit(b, 'topBlur');
      assert.deepEqual(commands, [], action);
    }
  });

  test(platform + 'で重複した行に古い入力を渡さず、別の行は引き継ぐ', () => {
    const {show, emit, events} = editingRows(platform);
    const [a, b] = show(1, 2);
    const [first, kept, last] = show(1, 2, 1);
    assert.equal(b.tag, kept.tag);
    assert.equal(new Set([first.tag, a.tag, last.tag]).size, 3);
    emit(a, 'topChange', {eventCount: 1, text: '変更前'});
    const [one] = show(1, 2);
    assert.notEqual(one.tag, first.tag);
    assert.notEqual(one.tag, last.tag);
    emit(first, 'topChange', {eventCount: 2, text: '重複'});
    emit(last, 'topChange', {eventCount: 2, text: '重複'});
    emit(kept, 'topChange', {eventCount: 2, text: '本店'});
    assert.deepEqual(events, [[7, 4, '本店']]);
  });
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
  render([4]);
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
  render([4, 2, 2, 1, 50]);
  assert.equal(frames[2].children[0].children[0].children[0].props.text, '2');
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

test('iOSではタッチとVoiceOverを重複させず、Androidの波紋を呼ばない', () => {
  const {render, frames, fabric, events, commands} = sample('ios');
  render(initial);
  const [count, row] = frames[0].children[0].children;
  assert.equal(count.props.accessible, true);
  const add = row.children[1];
  assert.equal(add.props.accessibilityRole, 'button');
  assert.equal(add.props.accessibilityLabel, '+');
  assert.equal(add.props.onAccessibilityTap, true);
  assert.equal(add.children[0].props.accessible, false);
  assert.ok(!('nativeForegroundAndroid' in add.props));

  const touch = {identifier: 0, pageX: 45, pageY: 80};
  fabric.emit(add.handle, 'topTouchStart', touch);
  fabric.emit(add.handle, 'topTouchCancel', touch);
  fabric.emit(add.handle, 'topTouchStart', touch);
  fabric.emit(add.handle, 'topTouchEnd', touch);
  fabric.emit(add.handle, 'topClick', {pointerType: 'touch'});
  fabric.emit(add.handle, 'topAccessibilityTap', {});
  assert.deepEqual(commands, []);
  assert.deepEqual(events, [
    [5, 0, 45, 80], [5, 3, 45, 80], [5, 0, 45, 80], [5, 2, 45, 80],
    [5, 0, 0, 0], [5, 2, 0, 0],
  ]);
});

test('iOSの同時タッチで別のボタンの指が先頭にあっても、押した指を追跡する', () => {
  const {render, frames, fabric, events} = sample('ios');
  render(initial);
  const [sub, add] = frames[0].children[0].children[1].children;
  const left = {target: sub.tag, identifier: 0, pageX: 20, pageY: 80};
  const right = {target: add.tag, identifier: 1, pageX: 90, pageY: 80};
  const changedTouches = [left, right];
  for (const button of [add, sub]) {
    fabric.emit(button.handle, 'topTouchStart', {...left, touches: changedTouches, changedTouches});
  }
  fabric.emit(sub.handle, 'topTouchEnd', left);
  fabric.emit(add.handle, 'topTouchEnd', right);
  assert.deepEqual(events, [[5, 0, 90, 80], [5, 2, 90, 80]]);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で同じ指とボタンの古い終了通知と別の指を無視する', () => {
    const {render, frames, fabric, events} = sample(platform);
    render(initial);
    const [sub, add] = frames[0].children[0].children[1].children;
    const first = {target: sub.tag, identifier: 0, pageX: 10, pageY: 20, timestamp: 10};
    const next = {...first, timestamp: 30};
    const secondFinger = {...next, target: add.tag, identifier: 1, timestamp: 31};
    fabric.emit(sub.handle, 'topTouchStart', {...first, touches: [first]});
    fabric.emit(sub.handle, 'topTouchStart', {...next, touches: [next]});
    fabric.emit(add.handle, 'topTouchStart', {...secondFinger, touches: [next, secondFinger]});
    fabric.emit(sub.handle, 'topTouchEnd', {...first, timestamp: 20});
    fabric.emit(add.handle, 'topTouchEnd', secondFinger);
    fabric.emit(sub.handle, 'topTouchEnd', {...next, timestamp: 40, pageX: 12});
    assert.deepEqual(events, [[4, 0, 10, 20], [4, 3, 0, 0], [4, 0, 10, 20], [4, 2, 12, 20]]);
  });

  test(platform + 'で終了通知が来なかった指を次のタップに持ち越さない', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(initial);
    const [sub, add] = frames[0].children[0].children[1].children;
    const left = {target: sub.tag, identifier: 0, pageX: 20, pageY: 80};
    const right = {target: add.tag, identifier: 1, pageX: 90, pageY: 80};
    fabric.emit(sub.handle, 'topTouchStart', {...left, touches: [left]});
    fabric.emit(add.handle, 'topTouchStart', {...right, touches: [right]});
    fabric.emit(sub.handle, 'topTouchCancel', left);
    fabric.emit(add.handle, 'topTouchEnd', right);
    assert.deepEqual(events.map(([id, phase]) => [id, phase]), [[4, 0], [4, 3], [5, 0], [5, 2]]);
    if (platform === 'android') assert.deepEqual(commands[2], [sub, 'setPressed', [false]]);
  });

  test(platform + 'で同じ指の番号を使い直しても、前のボタンを離した通知では確定しない', () => {
    const {render, frames, fabric, events} = sample(platform);
    render(initial);
    const [sub, add] = frames[0].children[0].children[1].children;
    const left = {target: sub.tag, identifier: 0, pageX: 20, pageY: 80};
    const right = {target: add.tag, identifier: 0, pageX: 90, pageY: 80};
    fabric.emit(sub.handle, 'topTouchStart', {...left, touches: [left]});
    fabric.emit(add.handle, 'topTouchStart', {...right, touches: [right]});
    fabric.emit(sub.handle, 'topTouchEnd', left);
    fabric.emit(add.handle, 'topTouchEnd', right);
    assert.deepEqual(events.map(([id, phase]) => [id, phase]), [[4, 0], [4, 3], [5, 0], [5, 2]]);
  });
}

function string(value) {
  const points = Array.from(value, (char) => char.codePointAt(0));
  return [points.length, ...points];
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で本文のコピーと表示行数を切り替えても元の文章を保つ', () => {
    const {render, frames} = sample(platform);
    const body = () => frames.at(-1).children[0];
    const full = '一行目\n\n三行目 📚';
    render([1, 61, 1, 0, 0, 16, ...string(full), 1, 2]);
    const first = body();
    assert.equal(first.name, 'RCTText');
    assert.equal(first.props.selectable, true);
    assert.equal(first.props.numberOfLines, 2);
    assert.equal(first.props.ellipsizeMode, 'tail');
    assert.equal(first.children[0].props.text, full);
    render([2, 1, ...string(full + '!')]);
    assert.equal(body().tag, first.tag);
    assert.equal(body().props.selectable, true);
    assert.equal(body().children[0].props.text, full + '!');
    render([5, 71, 1, 0, 0, 20, 0, 1, -1, -1, -1, 0, 1, ...string(full), 0, 3]);
    assert.equal(body().props.fontWeight, 'bold');
    assert.equal(body().props.numberOfLines, 3);
    assert.ok(!body().props.selectable);
    render([5, 61, 1, 0, 0, 16, ...string(full), 1, 0]);
    assert.ok(!body().props.numberOfLines);
    assert.ok(!body().props.ellipsizeMode);
    assert.equal(body().props.selectable, true);
    render([5, 3, 1, 0, 0, 16, ...string(full)]);
    assert.ok(!body().props.selectable);
    assert.equal(body().tag, first.tag);
    assert.equal(body().children[0].props.text, full);
  });

  test(platform + 'で本文と読み上げ名を独立して更新し、読み上げ名を解除できる', () => {
    const {render, frames} = sample(platform);
    const label = () => frames.at(-1).children[0];
    render([1, 69, 1, 0, 0, 16, ...string('30 pt'), ...string('30ポイント'), 0, 0, 2]);
    const initial = label();
    assert.equal(initial.props.accessible, true);
    assert.equal(initial.props.accessibilityLabel, '30ポイント');
    assert.equal(initial.props.numberOfLines, 2);
    assert.equal(initial.children[0].props.text, '30 pt');
    render([5, 69, 1, 0, 0, 16, ...string('30 pt'), ...string('残り30ポイント📚'), 1, 1, 2]);
    assert.equal(label().tag, initial.tag);
    assert.equal(label().props.accessibilityLabel, '残り30ポイント📚');
    assert.equal(label().props.selectable, true);
    assert.equal(label().props.ellipsizeMode, 'middle');
    assert.equal(label().children[0].props.text, '30 pt');
    render([2, 1, ...string('30pt')]);
    assert.equal(label().children[0].props.text, '30pt');
    assert.equal(label().props.accessibilityLabel, '残り30ポイント📚');
    render([5, 3, 1, 0, 0, 16, ...string('30pt')]);
    assert.equal(label().tag, initial.tag);
    assert.equal(label().props.accessibilityLabel, null);
    assert.equal(label().props.selectable, null);
    assert.equal(label().props.numberOfLines, null);
    assert.equal(label().props.accessible, platform === 'ios' ? true : null);
    assert.equal(label().children[0].props.text, '30pt');
  });

  test(platform + 'で読み上げ名を外してもコピーできる本文のフォーカスを保つ', () => {
    const {render, frames} = sample(platform);
    const current = () => frames.at(-1).children[0];
    render([1, 69, 1, 0, 0, 16, ...string('30 pt'), ...string('残り30ポイント'), 0, 1, 0]);
    const tag = current().tag;
    assert.equal(current().props.accessible, true);
    render([5, 61, 1, 0, 0, 16, ...string('30 pt'), 1, 0]);
    assert.equal(current().tag, tag);
    assert.equal(current().props.selectable, true);
    assert.equal(current().props.accessibilityLabel, null);
    assert.equal(current().props.accessible, true);
    render([5, 69, 1, 0, 0, 16, ...string('31 pt'), ...string('残り31ポイント'), 0, 1, 0]);
    assert.equal(current().tag, tag);
    assert.equal(current().props.accessible, true);
    assert.equal(current().props.selectable, true);
    assert.equal(current().props.accessibilityLabel, '残り31ポイント');
    assert.equal(current().children[0].props.text, '31 pt');
  });

  test(platform + 'で上下と左右の余白を分け、再描画で元に戻す', () => {
    const {render, frames} = sample(platform);
    const root = () => frames.at(-1).children[0];
    const check = (view, x, y) => {
      assert.equal(view.props.paddingHorizontal, x);
      assert.equal(view.props.paddingVertical, y);
      assert.ok(view.props.padding == null);
    };
    render([
      1, 481, 1, 14, 6, 16, 8, 5,
      483, 2, 10, 0, 16, 2, ...string('A'),
      484, 3, 10, 0, 16, 4, ...string('B'),
      915, 4, 12, 0, 16, 0, 1, 0, -1, -1, -1, 0, 0, 0, ...string('入力'), ...string('検索'),
      486, 5, 6, 0, 16, 3, 0, 0,
      544, 6, 2, 0, 16, 1, 20, 24, ...string('photo'), 0,
    ]);
    check(root(), 14, 8);
    assert.equal(root().props.gap, 6);
    const [name, action, field, list, photo] = root().children;
    check(name, 10, 2);
    check(action, 10, 4);
    assert.equal(action.props.minHeight, 48);
    assert.equal(action.children[0].props.padding, 0);
    assert.equal(action.children[0].props.paddingVertical, undefined);
    check(field, 12, 0);
    assert.equal(field.props.flex, 1);
    assert.equal(field.props.editable, false);
    assert.equal(field.props.placeholder, '入力');
    assert.equal(field.props.accessibilityLabel, '検索');
    check(list.children[0], 6, 3);
    check(photo, 2, 1);

    render([5, 3, 2, 6, 0, 16, ...string('A'), 5, 4, 3, 8, 0, 16, ...string('B')]);
    for (const [index, before, padding] of [[0, name, 6], [1, action, 8]]) {
      const view = root().children[index];
      assert.equal(view.tag, before.tag);
      assert.equal(view.props.padding, padding);
      assert.equal(view.props.paddingHorizontal, null);
      assert.equal(view.props.paddingVertical, null);
    }
    render([5, 484, 3, 12, 0, 16, 4, ...string('B')]);
    check(root().children[1], 12, 4);
  });

  test(platform + 'で1行の省略位置を変えても本文と操作名に全文が残る', () => {
    const {render, frames, fabric, events} = sample(platform);
    const title = '同じ名前の長い書店📚中央駅前支店';
    const current = () => frames.at(-1).children[0];
    render([1, 67, 1, 0, 0, 16, ...string(title), 1, 1]);
    const first = current();
    assert.equal(first.props.numberOfLines, 1);
    assert.equal(first.props.ellipsizeMode, 'head');
    assert.equal(first.props.selectable, true);
    render([5, 77, 1, 0, 0, 16, 0, 1, -1, -1, -1, 0, 1, ...string(title), 0, 2]);
    assert.equal(current().tag, first.tag);
    assert.equal(current().props.ellipsizeMode, 'middle');
    assert.equal(current().props.fontWeight, 'bold');
    assert.equal(current().children[0].props.text, title);
    assert.ok(!current().props.selectable);
    render([5, 61, 1, 0, 0, 16, ...string(title), 1, 3]);
    assert.equal(current().props.ellipsizeMode, 'tail');
    assert.equal(current().props.numberOfLines, 3);
    render([1, 68, 1, 0, 0, 16, ...string(title), 0, -1, -1, 0, 2]);
    const action = current();
    assert.equal(action.props.accessibilityLabel, title);
    assert.equal(action.children[0].props.ellipsizeMode, 'middle');
    assert.equal(action.children[0].props.numberOfLines, 1);
    const activate = platform === 'ios' ? 'topAccessibilityTap' : 'topClick';
    fabric.emit(action.handle, activate, {});
    assert.equal(events.length, 2);
    render([5, 78, 1, 0, 0, 16, 0, 0, -1, -1, 4, 0, 0,
      ...string(title), ...string('本を返す'), -1, 1, 1, 1]);
    assert.equal(current().props.accessibilityLabel, '本を返す');
    assert.equal(current().props.accessibilityState.selected, true);
    assert.equal(current().children[0].children[0].props.text, title);
    assert.equal(current().children[0].props.ellipsizeMode, 'head');
    fabric.emit(action.handle, activate, {});
    assert.equal(events.length, 2);
    render([5, 4, 1, 0, 0, 16, ...string(title)]);
    assert.ok(!current().children[0].props.numberOfLines);
    assert.ok(!current().children[0].props.ellipsizeMode);
  });

  test(platform + 'でボタンの行数を変えても全文と読み上げ名を保ち、有効なときだけ操作できる', () => {
    const {render, frames, fabric, events} = sample(platform);
    const activate = platform === 'ios' ? 'topAccessibilityTap' : 'topClick';
    const full = '駅前の書店📚\n会員番号';
    const action = () => frames.at(-1).children[0];
    const line = () => action().children[0];
    render([1, 66, 1, 0, 0, 16, ...string(full), 0, -1, -1, 0, 1]);
    const first = action();
    assert.equal(first.props.accessibilityLabel, full);
    assert.equal(line().props.numberOfLines, 1);
    assert.equal(line().props.ellipsizeMode, 'tail');
    assert.ok(!line().props.selectable);
    assert.equal(line().children[0].props.text, full);
    fabric.emit(first.handle, activate, {});
    assert.equal(events.length, 2);

    render([5, 76, 1, 6, 0, 20, 0, 0, -1, -1, 10, 0, 1,
      ...string(full), ...string('本を返す'), 1, -1, 1, 2]);
    assert.equal(action().tag, first.tag);
    assert.equal(action().props.accessibilityLabel, '本を返す');
    assert.equal(action().props.accessibilityRole, 'checkbox');
    assert.equal(action().props.accessible, true);
    assert.deepEqual(action().props.accessibilityState, {checked: true, selected: false, disabled: true});
    assert.equal(line().props.numberOfLines, 2);
    fabric.emit(action().handle, activate, {});
    assert.equal(events.length, 2);

    // 無効にしたチェックボックスも、TalkBackが役割と選択状態を伝えられるようにする。
    render([5, 8, 1, 0, 0, 16, ...string(full), ...string('本'), 0, -1, 1]);
    assert.equal(action().tag, first.tag);
    assert.equal(action().props.accessible, true);
    assert.equal(action().props.accessibilityRole, 'checkbox');
    assert.equal(action().props.accessibilityLabel, '本');
    assert.deepEqual(action().props.accessibilityState, {checked: false, selected: false, disabled: true});
    fabric.emit(action().handle, activate, {});
    assert.equal(events.length, 2);

    render([5, 4, 1, 0, 0, 16, ...string(full)]);
    assert.equal(action().tag, first.tag);
    assert.ok(!line().props.numberOfLines);
    assert.ok(!line().props.ellipsizeMode);
    assert.equal(line().children[0].props.text, full);
    assert.equal(action().props.accessibilityLabel, full);
    fabric.emit(action().handle, activate, {});
    assert.equal(events.length, 4);
  });

  test(platform + 'で一覧が変わっても同じ絞り込みを引き継ぎ、別の操作には通知を渡さない', () => {
    const {render, frames, fabric, events} = sample(platform);
    const activate = platform === 'ios' ? 'topAccessibilityTap' : 'topClick';
    function show(label, selected, extra, checked = -1) {
      render([1, 1, 1, 0, 0, 16, extra ? 2 : 1,
        ...(extra ? [3, 2, 0, 0, 16, ...string('一覧')] : []),
        2, extra ? 3 : 2, 0, 0, 16, 1,
          8, extra ? 4 : 3, 0, 0, 16, ...string(label), 0, checked, selected, 0,
      ]);
      return frames.at(-1).children[0].children.at(-1).children[0];
    }
    const filter = show('完了', 0, false);
    const touch = {identifier: 0, pageX: 10, pageY: 20};
    fabric.emit(filter.handle, 'topTouchStart', touch);
    const active = show('完了', 1, true);
    assert.equal(active.tag, filter.tag);
    assert.equal(active.props.accessibilityState.selected, true);
    fabric.emit(filter.handle, 'topTouchEnd', touch);
    fabric.emit(active.handle, activate, {});
    assert.deepEqual(events, [[3, 0, 10, 20], [4, 0, 0, 0], [4, 2, 0, 0]]);
    const other = show('すべて', 0, true);
    assert.notEqual(other.tag, active.tag);
    const check = show('すべて', 0, true, 1);
    assert.notEqual(check.tag, other.tag);
    const action = show('すべて', -1, true);
    assert.notEqual(show('すべて', 1, true).tag, action.tag);
    for (const old of [active, other, check, action]) fabric.emit(old.handle, activate, {});
    assert.equal(events.length, 3);
  });

  test(platform + 'で文字とボタンの装飾を付け外ししても初回描画と同じになる', () => {
    const root = [1, 1, 1, 0, 0, 16, 2];
    const plain = [
      [3, 2, 0, 0, 16, ...string('本')],
      [8, 3, 0, 0, 16, ...string('○'), ...string('返却'), 0, 0, 0],
    ];
    const styled = [
      [13, 2, 4, 0, 18, 1, 1, 0xff424242, -1, -1, 1, 1, ...string('返却済み')],
      [18, 3, 6, 0, 22, 0, 0, 0xff104020, 0xffcdeedd, 10, 0, 1, ...string('✓'), ...string('返却'), 1, 0, 1],
    ];
    function snapshot({name, props, children}) {
      const visible = Object.fromEntries(Object.entries(props).filter(([, value]) => value !== null));
      return {name, props: visible, children: children.map(snapshot)};
    }
    const app = sample(platform);
    app.render([...root, ...plain.flat()]);
    for (const next of [styled, plain]) {
      app.render([2, 2, ...string('編集中')]);
      app.render([5, ...next[0], 5, ...next[1]]);
      const fresh = sample(platform);
      fresh.render([...root, ...next.flat()]);
      assert.deepEqual(snapshot(app.frames.at(-1)), snapshot(fresh.frames[0]));
    }
  });

  test(platform + 'で無効なボタンの文字を親の背景に合わせ、再開時に指定色を戻す', () => {
    const {render, frames} = sample(platform);
    const brightness = color => {
      const [r, g, b] = [16, 8, 0].map(shift => {
        const n = ((color >>> shift) & 255) / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    };
    const over = (top, bottom) => {
      const a = (top >>> 24) / 255;
      let rgb = 0;
      for (const shift of [16, 8, 0]) {
        const channel = c => (c >>> shift) & 255;
        rgb |= Math.round(a * channel(top) + (1 - a) * channel(bottom)) << shift;
      }
      return rgb;
    };
    for (const [panel, tint, fill, ink] of [
      [0xffffffff, 0, 0xff006b59, -1],
      [0xff102120, 0, 0xffeab487, 0xff333333],
      [0xff080910, 0x66988990, 0x88006b59, 0xfffaffff],
      [0xff737373, 0, 0x00000000, 0xff757575],
      [0xff68777f, 0x44000000, 0x77999999, 0xff808080],
    ]) {
      const group = (id, color) => [11, id, 12, 0, 18, 0, 0, -1, color, -1, 0, 0, 1];
      const button = flag => [18, 3, 12, 0, 18, 0, 0, ink, fill, 8, 0, 1,
        ...string('確認'), ...string('確認'), -1, -1, flag];
      const last = () => frames.at(-1).children[0].children[0].children[0];
      render([1, ...group(1, panel), ...group(2, tint), ...button(1)]);
      const disabled = last();
      const background = disabled.props.backgroundColor;
      const text = disabled.children[0].props.color;
      assert.equal(disabled.props.opacity ?? 1, 1);
      assert.equal(text >>> 24, 255);
      assert.ok((background >>> 24) <= (fill >>> 24));
      const a = brightness(over(background, over(tint, panel)));
      const b = brightness(text);
      assert.ok(Math.max(a, b) / Math.min(a, b) >= 4.5);
      render([5, ...button(0)]);
      assert.equal(last().tag, disabled.tag);
      assert.equal(last().props.backgroundColor, fill | 0);
      assert.equal(last().children[0].props.color, ink | 0);
      render([5, ...button(1)]);
      assert.equal(last().props.backgroundColor, background);
      assert.equal(last().children[0].props.color, text);
    }
  });

  test(platform + 'で押しているボタンの無効化と再開を同じ要素に反映する', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    const plain = [4, 1, 0, 0, 16, ...string('保存')];
    render([1, ...plain]);
    const button = frames[0].children[0];
    const press = {identifier: 0, pageX: 30, pageY: 12};
    const activate = platform === 'ios' ? 'topAccessibilityTap' : 'topClick';
    fabric.emit(button.handle, 'topTouchStart', press);
    render([4, 5, 8, 1, 0, 0, 16, ...string('保存'), 0, -1, 1, 1]);
    const disabled = frames[1].children[0];
    assert.equal(disabled.tag, button.tag);
    assert.deepEqual(disabled.props.accessibilityState, {selected: true, disabled: true});
    if (platform === 'android') assert.deepEqual(commands.at(-1), [button, 'setPressed', [false]]);
    fabric.emit(button.handle, activate, {});
    render([5, ...plain]);
    const restored = frames[2].children[0];
    assert.equal(restored.tag, button.tag);
    assert.equal(restored.props.backgroundColor, button.props.backgroundColor);
    assert.equal(restored.children[0].props.color, button.children[0].props.color);
    assert.deepEqual(restored.props.accessibilityState, {selected: false, disabled: false});
    fabric.emit(button.handle, 'topTouchEnd', press);
    assert.deepEqual(events, [[1, 0, 30, 12]]);
    fabric.emit(restored.handle, activate, {});
    assert.deepEqual(events.slice(1), [[1, 0, 0, 0], [1, 2, 0, 0]]);
  });

  test(platform + 'で読み上げ名、チェック状態と選択状態を渡し、無効なボタンを操作させない', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render([
      1, 2, 1, 0, 0, 16, 3,
        8, 2, 0, 0, 16, ...string('✓'), ...string('本を返す📚'), 1, 0, 0,
        8, 3, 0, 0, 16, ...string('完了'), ...string(''), -1, 1, 0,
        8, 4, 0, 0, 16, ...string('削除'), ...string('本を削除'), -1, 0, 1,
    ]);
    const [check, filter, remove] = frames[0].children[0].children;
    assert.equal(check.props.accessibilityRole, 'checkbox');
    assert.equal(check.props.accessibilityLabel, '本を返す📚');
    assert.equal(check.children[0].children[0].props.text, '✓');
    assert.deepEqual(check.props.accessibilityState, {checked: true, selected: false, disabled: false});
    assert.equal(filter.props.accessibilityRole, 'button');
    assert.equal(filter.props.accessibilityLabel, '完了');
    assert.deepEqual(filter.props.accessibilityState, {selected: true, disabled: false});
    assert.equal(remove.props.accessibilityLabel, '本を削除');
    assert.equal(remove.props.accessibilityState.disabled, true);
    assert.equal(remove.props.onAccessibilityTap, undefined);
    assert.equal(remove.props.nativeForegroundAndroid, undefined);
    assert.ok((remove.props.backgroundColor >>> 24) < 255);
    const activate = platform === 'ios' ? 'topAccessibilityTap' : 'topClick';
    for (const type of ['topTouchStart', 'topTouchEnd', activate]) {
      fabric.emit(remove.handle, type, {identifier: 0, pageX: 12, pageY: 10});
    }
    assert.deepEqual(commands, []);
    assert.deepEqual(events, []);
    fabric.emit(check.handle, activate, {});
    assert.deepEqual(events, [[2, 0, 0, 0], [2, 2, 0, 0]]);
  });
}

function list(value = '', placeholder = '追加', rows = [], key = 0, more = false) {
  return new Float64Array([
    1,
    11, 1, 16, 12, 16, 1, 2, -1, 0xfff6f6f6, -1, 0, 0, 2,
      15, 2, 8, 0, 18, 0, 0, 0xff121314, 0xffffffff, 12, 0, 0,
        ...string(value), ...string(placeholder),
      more ? 36 : 16, 3, 4, 8, 16, 1, 2, -1, -1, -1, 0, 0, key, rows.length,
        ...rows.flatMap((row, i) => [
          13, i + 4, 0, 0, 16, 0, 1, 0xff606060, -1, -1, 1, 1, ...string(row),
        ]),
  ]);
}

for (const platform of ['android', 'ios']) {
  test(`${platform}の末尾通知は同じ位置で繰り返さず、入れ替え前の一覧からは受け取らない`, () => {
    const {render, frames, fabric, events} = sample(platform);
    const current = () => frames.at(-1).children[0].children[1];
    const scroll = (view, y, content = 1200) => fabric.emit(view.handle, 'topScroll', {
      contentOffset: {y}, contentSize: {height: content}, layoutMeasurement: {height: 300},
    });
    render(list('', '追加', ['先頭'], 1, true));
    const first = current();
    assert.ok(first.props.onScroll);
    assert.ok(first.props.scrollEventThrottle <= 16);
    fabric.emit(first.handle, 'topScroll', {});
    scroll(first, NaN);
    scroll(first, 0, 500);
    scroll(first, 50, 240);
    scroll(first, 599);
    assert.deepEqual(events, []);
    scroll(first, 600);
    for (let y = 601; y <= 900; y++) scroll(first, y);
    assert.equal(events.length, 1);
    render(list('', '追加', ['先頭', '次'], 1, true));
    scroll(current(), 650);
    assert.deepEqual(events, [[3, 6, 6, 0]]);
    scroll(current(), 300);
    scroll(current(), 750);
    scroll(current(), 1120, 1500);
    assert.equal(events.length, 3);
    render(list('', '追加', ['別'], 2, true));
    scroll(first, 600);
    scroll(current(), 600);
    assert.equal(events.length, 4);
    render(list('', '追加', ['末尾'], 2));
    assert.ok(!current().props.onScroll);
    scroll(current(), 800, 1300);
    assert.equal(events.length, 4);
  });
}

test('入力中は変換結果を書き戻さず、クリアするときだけ最新の編集番号を使う', () => {
  const {render, frames, fabric, commands, events} = sample();
  render(list());
  const [field] = frames[0].children[0].children;
  assert.equal(field.name, 'AndroidTextInput');
  assert.equal(field.props.multiline, false);
  assert.equal(field.props.color, 0xff121314 | 0);
  assert.equal(field.props.backgroundColor, -1);
  assert.equal(field.props.borderRadius, 12);
  fabric.emit(field.handle, 'topTouchEnd', {});
  fabric.emit(field.handle, 'topChange', {text: '日本語', eventCount: 8});
  fabric.emit(field.handle, 'topChange', {text: '日本', eventCount: 6});
  assert.deepEqual(events, [[2, 4, '日本語']]);
  render([3, 2, ...string('日本語')]);
  assert.deepEqual(commands, [[field, 'focus', []]]);
  assert.equal(frames.length, 1);
  render([3, 2, 0]);
  assert.deepEqual(commands[1].slice(1), ['setTextAndSelection', [8, '', 0, 0]]);
  assert.equal(frames[1].children[0].children[0].tag, field.tag);
});

test('iOSの入力中も同じ欄を保ち、一覧のスクロールでキーボードを閉じられる', () => {
  const {render, frames, fabric, events, commands, fitKeyboard} = sample('ios');
  render(list());
  const [field, scroll] = frames[0].children[0].children;
  assert.equal(field.name, 'RCTMultilineTextInputView');
  assert.equal(field.props.numberOfLines, 1);
  assert.equal(field.props.submitBehavior, 'blurAndSubmit');
  assert.equal(field.props.accessible, true);
  assert.equal(field.props.placeholder, '追加');
  assert.equal(field.props.accessibilityLabel, null);
  assert.ok(!('underlineColorAndroid' in field.props));
  assert.equal(scroll.name, 'RCTScrollView');
  assert.equal(scroll.props.keyboardDismissMode, 'on-drag');
  assert.equal(scroll.children[0].name, 'RCTScrollContentView');
  fabric.emit(field.handle, 'topTouchEnd', {});
  fitKeyboard(500);
  fabric.emit(field.handle, 'topChange', {text: '買い物', eventCount: 3});
  render(list('買い物'));
  assert.deepEqual(events, [[2, 4, '買い物']]);
  assert.deepEqual(commands, []);
  render(list('', '追加', ['買い物']));
  assert.deepEqual(commands[0].slice(1), ['setTextAndSelection', [3, '', 0, 0]]);
  const last = frames.at(-1);
  assert.equal(last.props.maxHeight, 500);
  assert.equal(last.children[0].children[0].tag, field.tag);
  assert.equal(last.children[0].children[1].tag, scroll.tag);
  fitKeyboard(null);
  assert.equal(frames.at(-1).props.maxHeight, null);
});

test('行の追加や編集時に入力欄とスクロール領域のビューを維持する', () => {
  const {render, frames, fabric, commands} = sample();
  render(list('入力済み', '追加', ['買い物']));
  const column = frames[0].children[0];
  const [field, scroll] = column.children;
  assert.equal(column.props.flex, 1);
  assert.equal(column.props.alignItems, 'stretch');
  assert.equal(field.props.text, '入力済み');
  assert.equal(scroll.name, 'RCTScrollView');
  assert.equal(scroll.children.length, 1);
  const [content] = scroll.children;
  assert.equal(content.props.collapsable, false);
  assert.equal(content.props.gap, 8);
  const [label] = content.children;
  assert.equal(label.props.textAlign, 'left');
  assert.equal(label.props.fontWeight, 'bold');
  assert.equal(label.props.textDecorationLine, 'line-through');

  fabric.emit(field.handle, 'topChange', {text: '編集中', eventCount: 2});
  render(list('編集中', '追加', ['買い物', '本']));
  assert.equal(commands.length, 0);
  render(list('本📖', '編集', ['買い物', '本']));
  const [nextField, nextScroll] = frames[2].children[0].children;
  assert.equal(nextField.handle, field.handle);
  assert.equal(nextField.tag, field.tag);
  assert.equal(nextField.props.placeholder, '編集');
  assert.equal(nextField.props.text, '本📖');
  assert.deepEqual(commands[0].slice(1), ['setTextAndSelection', [2, '本📖', 3, 3]]);
  assert.equal(nextScroll.tag, scroll.tag);
  assert.equal(nextScroll.children[0].tag, content.tag);
  assert.equal(nextScroll.children[0].children.length, 2);
  render(list('本📖', '編集', ['本', '買い物'], 1));
  const [sameField, resetScroll] = frames[3].children[0].children;
  assert.equal(sameField.tag, field.tag);
  assert.notEqual(resetScroll.tag, scroll.tag);
});

test('キーボードを閉じるまでは一覧の再描画後も高さの上限を維持する', () => {
  const {render, frames, fitKeyboard} = sample();
  render(list());
  fitKeyboard(600);
  fitKeyboard(600);
  render(list('', '追加', ['買い物']));
  fitKeyboard(null);
  assert.deepEqual(frames.map(n => n.props.maxHeight), [null, 600, 600, null]);
  const fields = frames.map(n => n.children[0].children[0]);
  assert.ok(fields.every(n => n.tag === fields[0].tag));
});

test('入力値と文言の変更を同じ画面に反映し、取り除いた入力欄は操作できない', () => {
  const {render, frames, fabric, events} = sample();
  render(list('A', '追加', ['A']));
  render([3, 2, ...string('B'), 2, 4, ...string('C')]);
  assert.equal(frames.length, 2);
  const [field, scroll] = frames[1].children[0].children;
  assert.equal(field.props.text, 'B');
  assert.equal(scroll.children[0].children[0].children[0].props.text, 'C');
  render(initial);
  fabric.emit(field.handle, 'topChange', {text: 'D', eventCount: 1});
  assert.deepEqual(events, []);
});

test('案内文の挿入後も同じ入力欄から新しい番号で通知する', () => {
  const {render, frames, fabric, events} = sample();
  render(list());
  const [field, scroll] = frames[0].children[0].children;
  render([
    1,
    1, 1, 16, 12, 16, 3,
      3, 2, 0, 0, 16, ...string('入力してください'),
      5, 3, 8, 0, 18, 0, ...string('追加'),
      6, 4, 4, 8, 16, 0, 0,
  ]);
  const [, nextField, nextScroll] = frames[1].children[0].children;
  assert.equal(nextField.tag, field.tag);
  assert.equal(nextScroll.tag, scroll.tag);
  fabric.emit(field.handle, 'topChange', {text: '買い物', eventCount: 1});
  assert.deepEqual(events, [[3, 4, '買い物']]);
});

function form(...fields) {
  return [
    1, 1, 1, 0, 0, 16, fields.length,
    ...fields.flatMap(([hint, value, label, submit], i) => [
      (label === undefined ? 5 : 7) + (submit ? 20 : 0), i + 2, 0, 0, 16, ...string(value), ...string(hint),
      ...(label === undefined ? [] : string(label)),
    ]),
  ];
}

test('iOSで空欄と入力済みのどちらでも同じ名前を1回だけ読み上げる', () => {
  const {render, frames, fabric, commands} = sample('ios');
  const fields = () => frames.at(-1).children[0].children;
  const label = ({props, handle}) =>
    [props.accessibilityLabel, !handle.value && props.placeholder].filter(Boolean).join(' ');
  render(form(['店名', ''], ['例 0001', '', '会員番号']));
  const [name, number] = fields();
  assert.deepEqual(fields().map(label), ['店名', '会員番号 例 0001']);
  const change = (field, text, eventCount) => fabric.emit(field.handle, 'topChange', {text, eventCount});
  change(name, 'と', 1);
  assert.equal(label(fields()[0]), '店名');
  assert.equal(frames.length, 2);
  change(name, '図書館', 2);
  change(name, '', 1);
  change(number, '0123', 1);
  assert.equal(frames.length, 2);
  assert.deepEqual(fields().map(label), ['店名', '会員番号']);
  change(name, '', 3);
  assert.equal(label(fields()[0]), '店名');
  assert.equal(frames.length, 3);
  assert.deepEqual(commands, []);
  render([3, 2, ...string('古本屋')]);
  assert.equal(label(fields()[0]), '店名');
  render([3, 2, 0]);
  assert.equal(label(fields()[0]), '店名');
  assert.equal(fields()[0].tag, name.tag);
  assert.equal(commands.length, 2);
});

test('iOSで名前と入力例が一致する欄も、入力例の変更と再描画で作り直さない', () => {
  const {render, frames, fabric, commands} = sample('ios', (_id, _phase, value) => {
    render(form(['番号', value, '番号']));
  });
  const field = () => frames.at(-1).children[0].children[0];
  render(form(['例 0001', '', '番号']));
  const initial = field();
  assert.equal(initial.props.accessibilityLabel, '番号');
  render(form(['番号', '', '番号']));
  assert.equal(field().props.accessibilityLabel, null);
  fabric.emit(initial.handle, 'topChange', {text: '123', eventCount: 1});
  assert.equal(field().props.accessibilityLabel, '番号');
  assert.equal(frames.length, 3);
  assert.deepEqual(commands, []);
  render(form(['別の例', '', '番号']));
  assert.equal(field().props.accessibilityLabel, '番号');
  assert.equal(field().tag, initial.tag);
});

test('iOSでは番号欄だけ数字と記号から始め、改行キーで編集を終える', () => {
  const {render, frames} = sample('ios');
  render([
    1, 1, 1, 0, 0, 16, 2,
      17, 2, 12, 0, 18, 0, 0, 0xff121314, -1, 12, 0, 1,
        ...string('0012-A'), ...string('例 0001'), ...string('会員番号'),
      5, 3, 0, 0, 16, ...string(''), ...string('会員番号'),
  ]);
  const [number, text] = frames[0].children[0].children;
  assert.equal(number.name, 'RCTMultilineTextInputView');
  assert.equal(number.props.text, '0012-A');
  assert.equal(number.props.accessibilityLabel, '会員番号');
  assert.equal(number.props.placeholder, '例 0001');
  assert.equal(number.props.fontWeight, 'bold');
  assert.equal(number.props.multiline, true);
  assert.equal(number.props.numberOfLines, 1);
  assert.equal(number.props.submitBehavior, 'blurAndSubmit');
  assert.equal(number.props.keyboardType, 'numbers-and-punctuation');
  for (const prop of ['autoCorrect', 'spellCheck', 'smartInsertDelete']) {
    assert.equal(number.props[prop], false);
    assert.ok(!(prop in text.props));
  }
  assert.equal(text.name, 'RCTMultilineTextInputView');
  assert.equal(text.props.multiline, true);
  assert.equal(text.props.numberOfLines, 1);
  assert.equal(text.props.submitBehavior, 'blurAndSubmit');
  assert.ok(!('keyboardType' in text.props));
});

test('Androidの番号欄で英字や記号を入力でき、タップするとフォーカスする', () => {
  const {render, frames, fabric, commands} = sample('android');
  render(form(['ID', 'A-00', '注文番号']));
  const [field] = frames[0].children[0].children;
  assert.equal(field.name, 'AndroidTextInput');
  assert.equal(field.props.text, 'A-00');
  assert.equal(field.props.multiline, false);
  assert.equal(field.props.autoCapitalize, 'none');
  assert.equal(field.props.autoCorrect, false);
  assert.ok(!('keyboardType' in field.props));
  assert.ok(!('submitBehavior' in field.props));
  fabric.emit(field.handle, 'topTouchEnd', {});
  assert.deepEqual(commands, [[field, 'focus', []]]);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で保存済みの本文を表示し、最初の配置後にスクロールできる', () => {
    const {render, frames, fabric, commands, events} = sample(platform);
    const updates = [];
    fabric.setNativeProps = (node, props) => updates.push([node, props]);
    const body = '図書館📚 314\n\n'.repeat(10);
    const field = (code, text) => [
      1, code, 1, 14, 0, 16, ...string(text), ...string('記入'), ...string('メモ'),
    ];
    const current = () => frames.at(-1).children[0];
    render(field(60, body));
    const note = current();
    assert.equal(note.props.text, body);
    assert.equal(note.props.onLayout, platform === 'ios' ? true : undefined);
    assert.equal(note.props.scrollEnabled, platform === 'ios' ? false : undefined);
    fabric.emit(note.handle, 'topChange', {text: body + '本', eventCount: 1});
    fabric.emit(note.handle, 'topLayout', {});
    fabric.emit(note.handle, 'topLayout', {});
    assert.deepEqual(updates, platform === 'ios'
      ? [[note, {scrollEnabled: true, onLayout: false}]] : []);
    assert.deepEqual(commands, []);
    assert.deepEqual(events, [[1, 4, body + '本']]);
    updates.length = 0;
    render(field(9, '新しい見出し'));
    assert.equal(current().props.onLayout, undefined);
    render(field(60, body));
    const stale = current();
    render(field(9, '別の見出し'));
    render(field(60, ''));
    assert.equal(current().props.onLayout, undefined);
    assert.equal(current().props.scrollEnabled, platform === 'ios' ? true : undefined);
    fabric.emit(stale.handle, 'topLayout', {});
    assert.deepEqual(updates, []);
  });

  test(`${platform}の複数行入力では改行を保ち、入力中のカーソルを移さない`, () => {
    const {render, frames, fabric, commands, events} = sample(platform);
    const body = '図書館📚\n\n返却日';
    const field = (code, text) => [
      1, code, 1, 6, 0, 16, ...string(text), ...string('記入'), ...string('メモ'),
    ];
    render(field(60, ''));
    const note = frames.at(-1).children[0];
    assert.equal(note.name, platform === 'ios' ? 'RCTMultilineTextInputView' : 'AndroidTextInput');
    assert.equal(note.props.multiline, true);
    assert.equal(note.props.accessibilityLabel, 'メモ');
    assert.equal(note.props.numberOfLines, 4);
    assert.equal(note.props.submitBehavior, 'newline');
    assert.equal(note.props.onSubmitEditing, undefined);
    assert.equal(note.props.keyboardType, undefined);
    assert.equal(note.props.autoCorrect, undefined);
    assert.equal(note.props.smartInsertDelete, platform === 'ios' ? false : undefined);
    if (platform === 'android') assert.equal(note.props.textAlignVertical, 'top');
    fabric.emit(note.handle, 'topChange', {text: body, eventCount: 2});
    fabric.emit(note.handle, 'topChange', {text: '古い', eventCount: 1});
    fabric.emit(note.handle, 'topSubmitEditing', {text: body});
    render(field(60, body));
    assert.equal(frames.at(-1).children[0].handle, note.handle);
    assert.deepEqual(events, [[1, 4, body]]);
    assert.deepEqual(commands, []);
    render(field(9, body));
    assert.notEqual(frames.at(-1).children[0].handle, note.handle);
    fabric.emit(note.handle, 'topChange', {text: '遅れて到着', eventCount: 3});
    assert.equal(events.length, 1);
  });

  test(`${platform}の複数行入力で決定時の移動と送信を指定できる`, () => {
    const {render, frames, fabric, commands, events} = sample(platform);
    const note = (code, id, name) => [code, id, 0, 0, 16, 0, 0, ...string(name)];
    render([1, 1, 1, 0, 0, 16, 2, ...note(100, 2, '住所'), ...note(80, 3, '備考')]);
    const [first, last] = frames.at(-1).children[0].children;
    assert.equal(first.props.returnKeyType, 'next');
    assert.equal(first.props.submitBehavior, 'submit');
    assert.equal(last.props.returnKeyType, 'done');
    assert.equal(last.props.submitBehavior, 'blurAndSubmit');
    fabric.emit(first.handle, 'topSubmitEditing', {text: ''});
    assert.deepEqual(commands, [[last, 'focus', []]]);
    fabric.emit(last.handle, 'topSubmitEditing', {text: ''});
    assert.deepEqual(events, [[3, 5, 0, 0]]);
    render([1, ...note(100, 1, '住所')]);
    assert.equal(frames.at(-1).children[0].props.submitBehavior, 'blurAndSubmit');
  });

  test(`${platform}で読み上げ名で同じ日付欄を区別し、確定した文字を反映して次の欄に進む`, () => {
    const {render, frames, fabric, commands, events} = sample(platform);
    const date = (id, label, value = '') => [
      49, id, 0, 0, 16, ...string(value), ...string('YYYY-MM-DD'), ...string(label),
    ];
    render([1, 1, 1, 0, 0, 16, 4,
      ...date(2, '開始日'), 3, 3, 0, 0, 16, ...string('から'), ...date(4, '終了日'),
      47, 5, 0, 0, 16, ...string('000'), ...string('例'), ...string('番号'),
    ]);
    const [start, , end, id] = frames.at(-1).children[0].children;
    for (const node of [start, end]) {
      assert.equal(node.props.placeholder, 'YYYY-MM-DD');
      assert.equal(node.props.multiline, platform === 'ios');
      assert.equal(node.props.keyboardType, undefined);
      assert.equal(node.props.autoCorrect, undefined);
      assert.equal(node.props.onSubmitEditing, true);
      assert.equal(node.props.returnKeyType, 'next');
      assert.equal(node.props.submitBehavior, 'submit');
    }
    assert.equal(start.props.accessibilityLabel, '開始日');
    assert.equal(end.props.accessibilityLabel, '終了日');
    assert.equal(id.props.onSubmitEditing, undefined);
    const submit = (field, text, eventCount) =>
      fabric.emit(field.handle, 'topSubmitEditing', {text, eventCount});
    submit(start, '2027', 4);
    submit(start, '202', 3);
    submit(end, '');
    submit(id, '000');
    assert.deepEqual(events, [[2, 4, '2027']]);
    assert.deepEqual(commands, [[end, 'focus', []], [id, 'focus', []]]);
    render([1, 1, 1, 0, 0, 16, 2, ...date(2, '終了日'), ...date(3, '開始日', '2027')]);
    const [movedEnd, movedStart] = frames.at(-1).children[0].children;
    assert.equal(movedStart.handle, start.handle);
    assert.equal(movedEnd.handle, end.handle);
    assert.equal(movedStart.props.onSubmitEditing, null);
    submit(movedStart, '2027');
    assert.equal(commands.length, 2);
    submit(movedEnd, '');
    assert.deepEqual(commands.at(-1), [movedStart, 'focus', []]);
  });

  test(`${platform}で次の入力欄が変わった場合は古い決定で移動しない`, () => {
    const {render, frames, fabric, commands, events} = sample(platform, () => {
      render([1, 1, 1, 0, 0, 16, 2, ...id('07'), 5, 3, 0, 0, 16, ...string(''), ...string('理由')]);
    });
    const id = value => [47, 2, 0, 0, 16, ...string(value), ...string('例'), ...string('番号')];
    render([1, 1, 1, 0, 0, 16, 2, ...id('0'), 5, 3, 0, 0, 16, ...string(''), ...string('店名')]);
    const [number] = frames[0].children[0].children;
    assert.equal(number.props.autoCorrect, false);
    assert.equal(number.props.returnKeyType, 'next');
    fabric.emit(number.handle, 'topSubmitEditing', {text: '07', eventCount: 1});
    assert.deepEqual(events, [[2, 4, '07']]);
    assert.deepEqual(commands, []);
    const [kept, reason] = frames.at(-1).children[0].children;
    fabric.emit(kept.handle, 'topSubmitEditing', {text: '07'});
    assert.deepEqual(commands, [[reason, 'focus', []]]);
  });

  test(`${platform}で入力を大文字に直した直後も変換前の文字で届く決定を1回だけ受け取る`, () => {
    const {render, frames, fabric, events} = sample(platform, (id, phase, text) => {
      if (phase === 4) render([3, id, ...string(text.toUpperCase())]);
    });
    render(form(['コード', '', '商品コード', true]));
    const [field] = frames[0].children[0].children;
    const edited = {text: 'ab', eventCount: 1};
    const done = platform === 'ios' ? edited : {text: edited.text};
    fabric.emit(field.handle, 'topChange', edited);
    assert.equal(field.handle.value, 'AB');
    fabric.emit(field.handle, 'topSubmitEditing', done);
    fabric.emit(field.handle, 'topSubmitEditing', done);
    assert.deepEqual(events, [[2, 4, 'ab'], [2, 5, 0, 0]]);
    fabric.emit(field.handle, 'topChange', {text: 'cd', eventCount: 2});
    render([3, 2, ...string('')]);
    fabric.emit(field.handle, 'topSubmitEditing', {text: 'cd', eventCount: 2});
    assert.deepEqual(events.slice(2), [[2, 4, 'cd']]);
  });

  test(`${platform}で決定キーを指定した欄だけが、現在の内容で送信する`, () => {
    const {render, frames, fabric, events} = sample(platform);
    render(form(['店名', '', undefined, true], ['例', '00', '会員番号', true], ['メモ', '']));
    const [name, id, note] = frames[0].children[0].children;
    for (const field of [name, id]) {
      assert.equal(field.props.onSubmitEditing, true);
      assert.equal(field.props.returnKeyType, 'done');
      assert.equal(field.props.submitBehavior, 'blurAndSubmit');
    }
    assert.equal(name.props.multiline, platform === 'ios');
    assert.equal(name.props.numberOfLines, 1);
    assert.equal(note.props.onSubmitEditing, undefined);
    fabric.emit(note.handle, 'topSubmitEditing', {text: ''});
    fabric.emit(name.handle, 'topChange', {text: '書店', eventCount: 2});
    fabric.emit(name.handle, 'topEndEditing', {text: '書店'});
    fabric.emit(name.handle, 'topBlur', {});
    fabric.emit(name.handle, 'topSubmitEditing', {text: '書店', eventCount: 1});
    fabric.emit(name.handle, 'topSubmitEditing', {text: '書'});
    assert.deepEqual(events, [[2, 4, '書店']]);
    const submit = (field, text) => fabric.emit(field.handle, 'topSubmitEditing', {text});
    submit(name, '書店');
    submit(id, '00');
    render(form(['店名', '書店'], ['例', '00', '会員番号']));
    const [kept] = frames.at(-1).children[0].children;
    assert.equal(kept.tag, name.tag);
    assert.equal(kept.props.onSubmitEditing, null);
    submit(kept, '書店');
    submit(id, '00');
    render(initial);
    submit(name, '書店');
    assert.deepEqual(events.slice(1), [[2, 5, 0, 0], [3, 5, 0, 0]]);
  });

  test(`${platform}で番号欄の並びや入力例が変わっても先頭の0と入力先を保つ`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(form(['例', '', '注文番号'], ['例', '', '商品番号'], ['例', '']));
    const [order, product, note] = frames[0].children[0].children;
    const send = (text, eventCount) => fabric.emit(order.handle, 'topChange', {text, eventCount});
    send('0', 1);
    render(form(['例', ''], ['例', '', '商品番号'], ['見本', '0', '注文番号']));
    const fields = frames.at(-1).children[0].children;
    assert.deepEqual(fields.map(f => f.tag), [note.tag, product.tag, order.tag]);
    assert.equal(fields[2].props.placeholder, '見本');
    send('000314159', 9);
    send('0003', 4);
    render([3, 4, ...string('000314159')]);
    assert.deepEqual(events, [[2, 4, '0'], [4, 4, '000314159']]);
    assert.deepEqual(commands, []);
    render([3, 4, ...string('BK-00')]);
    assert.deepEqual(commands[0].slice(1), ['setTextAndSelection', [9, 'BK-00', 5, 5]]);
  });

  test(`${platform}で番号欄の切り替え前の通知を別の欄に渡さない`, () => {
    const {render, frames, fabric, events} = sample(platform);
    let previous;
    for (const label of [undefined, '会員番号', '商品番号', undefined]) {
      render(form(['番号', '0', label]));
      const [current] = frames.at(-1).children[0].children;
      if (previous) {
        assert.notEqual(current.tag, previous.tag);
        fabric.emit(previous.handle, 'topChange', {text: '古い', eventCount: 99});
      }
      fabric.emit(current.handle, 'topChange', {text: '00', eventCount: 1});
      previous = current;
    }
    assert.deepEqual(events, Array(4).fill([2, 4, '00']));
  });

  test(`${platform}で案内文が消えても、その下の行の入力を受け取り続ける`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    const search = (notice, value) => [
      1, 1, 1, 0, 0, 16, notice ? 4 : 3,
      2, 2, 0, 0, 16, 0,
      ...(notice ? [3, 3, 0, 0, 16, ...string('完了')] : []),
      2, notice ? 4 : 3, 0, 0, 16, 1,
      5, notice ? 5 : 4, 0, 0, 16, ...string(value), ...string('検索'),
      2, notice ? 6 : 5, 0, 0, 16, 0,
    ];
    render(search(true, ''));
    const field = frames[0].children[0].children[2].children[0];
    fabric.emit(field.handle, 'topChange', {text: '0', eventCount: 1});
    render(search(false, '0'));
    fabric.emit(field.handle, 'topChange', {text: '001', eventCount: 2});
    render(search(true, '001'));
    fabric.emit(field.handle, 'topChange', {text: '0012', eventCount: 3});
    assert.deepEqual(events, [[5, 4, '0'], [4, 4, '001'], [5, 4, '0012']]);
    assert.equal(frames.at(-2).children[0].children[1].children[0].tag, field.tag);
    assert.equal(frames.at(-1).children[0].children[2].children[0].tag, field.tag);
    assert.deepEqual(commands, []);
  });

  test(`${platform}で先頭の欄を削除後、古い通知で後続の欄を上書きしない`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(form(['店名', '書店'], ['番号', '001']));
    const [store, number] = frames[0].children[0].children;
    render(form(['番号', '001']));
    const [remaining] = frames[1].children[0].children;
    fabric.emit(store.handle, 'topChange', {eventCount: 5, text: '本屋'});
    fabric.emit(number.handle, 'topChange', {eventCount: 1, text: '002'});
    assert.deepEqual(events, [[2, 4, '002']]);
    assert.equal(remaining.tag, number.tag);
    assert.deepEqual(commands, []);
  });

  test(platform + 'で同じ値の行を並べ替えても編集中の欄と次の移動先を保つ', () => {
    const {render, frames, events, commands, fabric} = sample(platform);
    const fields = () => frames.at(-1).children[0].children.map(row => row.children[0]);
    function show(...keys) {
      render([1, 1, 1, 0, 0, 16, keys.length, ...keys.flatMap((key, i) => [
        63, 2 * i + 2, 0, 0, 16, key, 1,
        45, 2 * i + 3, 0, 0, 16, ...string('店'), ...string('名前'),
      ])]);
    }
    show(0, 1);
    const [a, b] = fields();
    fabric.emit(b.handle, 'topChange', {eventCount: 4, text: '店'});
    show(2, 1, 0);
    const [c, kept, last] = fields();
    assert.equal(kept.tag, b.tag);
    assert.equal(last.tag, a.tag);
    assert.ok(c.tag !== a.tag && c.tag !== b.tag);
    show(1, 2);
    assert.deepEqual(fields().map(item => item.tag), [b.tag, c.tag]);
    fabric.emit(a.handle, 'topChange', {eventCount: 9, text: '削除後'});
    fabric.emit(b.handle, 'topChange', {eventCount: 3, text: '古い'});
    fabric.emit(b.handle, 'topChange', {eventCount: 5, text: '書店'});
    assert.deepEqual(events, [[5, 4, '店'], [3, 4, '書店']]);
    assert.equal(commands.length, 0);
    fabric.emit(b.handle, 'topSubmitEditing', {eventCount: 5, text: '書店'});
    assert.equal(commands.length, 1);
    assert.equal(commands[0][0].tag, c.tag);
    assert.equal(commands[0][1], 'focus');
  });

  test(platform + 'で異なる親の同じキーやキーなしの列を混同しない', () => {
    const {render, frames, events, fabric} = sample(platform);
    function show(reverse, key) {
      let id = 1;
      const column = k => [
        62, ++id, 0, 0, 16, k, 1,
        63, ++id, 0, 0, 16, 7, 1,
        5, ++id, 0, 0, 16, 0, 0,
      ];
      const unkeyed = () => [1, ++id, 0, 0, 16, 1, 5, ++id, 0, 0, 16, 0, 0];
      const columns = reverse
        ? [...unkeyed(), ...column(9), ...column(key)]
        : [...column(key), ...unkeyed(), ...column(9)];
      render([1, 1, 1, 0, 0, 16, 3, ...columns]);
      return frames.at(-1).children[0].children;
    }
    const [a, middle, b] = show(false, 1);
    const [first, kept, last] = show(true, 1);
    assert.equal(first.children[0].tag, middle.children[0].tag);
    assert.equal(last.children[0].children[0].tag, a.children[0].children[0].tag);
    assert.equal(kept.children[0].children[0].tag, b.children[0].children[0].tag);
    const old = a.children[0].children[0];
    const [fresh] = show(false, 3);
    assert.notEqual(fresh.children[0].children[0].tag, old.tag);
    fabric.emit(old.handle, 'topChange', {eventCount: 4, text: '無効'});
    assert.deepEqual(events, []);
  });

  test(`${platform}で入力欄を含む行が消えたら、残った行に古い通知を渡さない`, () => {
    const {render, frames, fabric, events} = sample(platform);
    const row = (id, value) => [
      2, id, 0, 0, 16, 1,
      5, id + 1, 0, 0, 16, ...string(value), ...string('番号'),
    ];
    render([1, 1, 1, 0, 0, 16, 2, ...row(2, '001'), ...row(4, '002')]);
    const removed = frames[0].children[0].children[0].children[0];
    render([1, 1, 1, 0, 0, 16, 1, ...row(2, '002')]);
    const kept = frames[1].children[0].children[0].children[0];
    fabric.emit(removed.handle, 'topChange', {eventCount: 8, text: '0019'});
    fabric.emit(kept.handle, 'topChange', {eventCount: 1, text: '0029'});
    assert.deepEqual(events, [[3, 4, '0029']]);
  });

  test(`${platform}で変換中に別の入力欄を前に追加してもカーソルを移さない`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(form(['番号', '']));
    const [number] = frames[0].children[0].children;
    fabric.emit(number.handle, 'topChange', {eventCount: 3, text: '001'});
    render(form(['店名', '書店'], ['番号', '001']));
    const [store, kept] = frames.at(-1).children[0].children;
    fabric.emit(number.handle, 'topChange', {eventCount: 4, text: '002'});
    fabric.emit(store.handle, 'topChange', {eventCount: 1, text: '本屋'});
    assert.deepEqual(events, [[2, 4, '001'], [3, 4, '002'], [2, 4, '本屋']]);
    assert.equal(kept.tag, number.tag);
    assert.deepEqual(commands, []);
  });

  test(`${platform}で同じ案内文の欄が減ったら残った値の入力先を保つ`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(form(['番号', '001'], ['番号', '002']));
    const [first, second] = frames[0].children[0].children;
    render(form(['番号', '002']));
    fabric.emit(first.handle, 'topChange', {eventCount: 2, text: '0019'});
    fabric.emit(second.handle, 'topChange', {eventCount: 1, text: '0029'});
    assert.deepEqual(events, [[2, 4, '0029']]);
    assert.equal(frames[1].children[0].children[0].tag, second.tag);
    assert.deepEqual(commands, []);
  });

  test(`${platform}で同じ案内文と値の欄が増減したら古い通知を引き継がない`, () => {
    const {render, frames, fabric, events} = sample(platform);
    render(form(['番号', '']));
    const [one] = frames[0].children[0].children;
    render(form(['番号', ''], ['番号', '']));
    const [left, right] = frames[1].children[0].children;
    fabric.emit(one.handle, 'topChange', {eventCount: 1, text: '古い'});
    render(form(['番号', '']));
    for (const field of [left, right]) {
      fabric.emit(field.handle, 'topChange', {eventCount: 2, text: '古い'});
    }
    const [current] = frames[2].children[0].children;
    fabric.emit(current.handle, 'topChange', {eventCount: 1, text: '新しい'});
    assert.deepEqual(events, [[2, 4, '新しい']]);
  });

  test(`${platform}で同じ案内文の欄が増えたときも変換中の文字と通知の順番を保つ`, () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    render(form(['名前', ''], ['番号', '0001']));
    const [name, number] = frames[0].children[0].children;
    fabric.emit(name.handle, 'topChange', {eventCount: 4, text: 'さくら'});
    render(form(['名前', ''], ['名前', 'さくら'], ['番号', '0001']));
    const [, kept, last] = frames.at(-1).children[0].children;
    assert.equal(kept.tag, name.tag);
    assert.equal(last.tag, number.tag);
    fabric.emit(name.handle, 'topChange', {eventCount: 3, text: 'さく'});
    fabric.emit(name.handle, 'topChange', {eventCount: 5, text: '桜'});
    assert.deepEqual(events, [[2, 4, 'さくら'], [3, 4, '桜']]);
    assert.deepEqual(commands, []);
  });
}

test('iOSで決定通知が最後の編集通知より先に届いても、文字を1回だけ反映してから送信する', () => {
  const {render, frames, fabric, events} = sample('ios');
  render(form(['店名', '', undefined, true]));
  const [field] = frames[0].children[0].children;
  fabric.emit(field.handle, 'topChange', {text: '書', eventCount: 1});
  const final = {text: '書店', eventCount: 2};
  fabric.emit(field.handle, 'topSubmitEditing', final);
  fabric.emit(field.handle, 'topChange', final);
  assert.deepEqual(events, [[2, 4, '書'], [2, 4, '書店'], [2, 5, 0, 0]]);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で次の入力先から無効な欄を除き、元に戻した欄で古い通知を無視する', () => {
    const {render, frames, events, commands, fabric} = sample(platform);
    function draw(numberLocked, memoLocked) {
      render([1, 1, 1, 0, 0, 16, 3,
        45, 2, 0, 0, 16, ...string('A'), ...string('名前'),
        numberLocked ? 127 : 47, 3, 0, 0, 16, ...string('007'), ...string('例'), ...string('番号'),
        memoLocked ? 180 : 80, 4, 0, 0, 16, ...string('本'), ...string('本文'), ...string('メモ')]);
      return frames.at(-1).children[0].children;
    }
    const [first, old, last] = draw(false, false);
    const [name, locked, memo] = draw(true, false);
    assert.equal(name.tag, first.tag);
    assert.notEqual(locked.tag, old.tag);
    assert.equal(memo.tag, last.tag);
    assert.equal(locked.props.editable, false);
    assert.equal(locked.props.accessibilityState.disabled, true);
    assert.equal(locked.props.text, '007');
    assert.notEqual(locked.props.color, old.props.color);
    assert.notEqual(locked.props.color, locked.props.placeholderTextColor);
    assert.equal(locked.props.accessibilityLabel, '番号');
    assert.ok(!locked.props.onSubmitEditing);
    if (platform === 'android') assert.equal(locked.props.focusable, false);
    const submit = field => fabric.emit(field.handle, 'topSubmitEditing', {eventCount: 1, text: 'A'});
    submit(name);
    assert.deepEqual(commands, [[memo, 'focus', []]]);
    commands.length = 0;
    const [, , disabledMemo] = draw(true, true);
    const top = frames.at(-1).children[0].children[0];
    assert.ok(!top.props.onSubmitEditing);
    submit(top);
    const delayed = field => {
      fabric.emit(field.handle, 'topTouchEnd', {});
      fabric.emit(field.handle, 'topChange', {eventCount: 2, text: '遅延'});
      fabric.emit(field.handle, 'topSubmitEditing', {eventCount: 3, text: '遅延'});
    };
    for (const field of [old, locked, disabledMemo]) delayed(field);
    const [again, enabled] = draw(false, true);
    for (const field of [old, locked, disabledMemo]) delayed(field);
    assert.deepEqual(events, []);
    assert.deepEqual(commands, []);
    assert.equal(enabled.props.editable, true);
    assert.notEqual(enabled.tag, locked.tag);
    assert.equal(enabled.props.color, old.props.color);
    submit(again);
    assert.deepEqual(commands, [[enabled, 'focus', []]]);
    fabric.emit(enabled.handle, 'topChange', {eventCount: 1, text: '001'});
    assert.deepEqual(events, [[3, 4, '001']]);
  });
}

test('Androidのボタンは文字の上でも余白でもボタン全体を操作する', () => {
  const {render, frames} = sample('android');
  render([
    1, 1, 1, 0, 0, 16, 4,
      3, 2, 0, 0, 16, ...string('注文'),
      4, 3, 0, 0, 16, ...string('戻る'),
      8, 4, 0, 0, 16, ...string('✓'), ...string('受け取る'), 1, 0, 0,
      8, 5, 0, 0, 16, ...string('次へ'), ...string(''), -1, 0, 1,
  ]);
  const [text, back, check, next] = frames[0].children[0].children;
  assert.equal(text.props.disabled, undefined);
  for (const button of [back, check, next]) {
    assert.equal(button.props.pointerEvents ?? 'auto', 'auto');
    assert.equal(button.props.accessible, true);
    assert.equal(button.children[0].props.disabled, true);
  }
  assert.equal(check.props.accessibilityLabel, '受け取る');
  assert.equal(check.props.accessibilityState.disabled, false);
  assert.equal(next.props.accessibilityState.disabled, true);
});

test('iOSではボタンの文字を読み上げの対象から外し、操作をボタンにまとめる', () => {
  const {render, frames} = sample('ios');
  render(initial);
  const [text, row] = frames[0].children[0].children;
  assert.equal(text.props.accessible, true);
  for (const button of row.children) {
    assert.equal(button.props.pointerEvents, 'box-only');
    assert.equal(button.children[0].props.accessible, false);
    assert.equal(button.children[0].props.disabled, undefined);
  }
});

for (const platform of ['android', 'ios']) {
  test(platform + 'の検索欄で入力中の候補を絞り込み、検索キーで確定できる', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    const draw = (code, value) => {
      render([1, code, 1, 0, 0, 16, ...string(value), ...string('例'), ...string('番号で検索')]);
      return frames.at(-1).children[0];
    };
    const field = draw(305, '');
    assert.equal(field.props.accessibilityLabel, '番号で検索');
    assert.equal(field.props.placeholder, '例');
    assert.equal(field.props.returnKeyType, 'search');
    assert.equal(field.props.submitBehavior, 'blurAndSubmit');
    assert.equal(field.props.disableFullscreenUI, platform === 'android' ? true : undefined);
    assert.equal(field.props.autoCapitalize, 'none');
    assert.ok(!field.props.onSubmitEditing);
    fabric.emit(field.handle, 'topChange', {text: '001', eventCount: 1});
    const query = draw(325, '001');
    assert.equal(query.handle, field.handle);
    assert.equal(query.props.returnKeyType, 'search');
    assert.equal(query.props.onSubmitEditing, true);
    fabric.emit(query.handle, 'topSubmitEditing', {text: '001'});
    const locked = draw(425, '001');
    assert.equal(locked.props.editable, false);
    fabric.emit(query.handle, 'topChange', {text: '002', eventCount: 2});
    fabric.emit(query.handle, 'topSubmitEditing', {text: '001'});
    assert.deepEqual(events, [[1, 4, '001'], [1, 5, 0, 0]]);
    assert.deepEqual(commands, []);
  });

  test(platform + 'で検索欄の次の入力先があるときだけ検索キーを次へに変える', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    const field = (id, name) => [345, id, 0, 0, 16, 0, 0, ...string(name)];
    render([1, 1, 1, 0, 0, 16, 2, ...field(2, '店名'), ...field(3, '商品')]);
    const [first, last] = frames.at(-1).children[0].children;
    assert.equal(first.props.returnKeyType, 'next');
    assert.equal(first.props.submitBehavior, 'submit');
    assert.equal(last.props.returnKeyType, 'search');
    assert.equal(last.props.submitBehavior, 'blurAndSubmit');
    fabric.emit(first.handle, 'topSubmitEditing', {text: ''});
    assert.deepEqual(commands, [[last, 'focus', []]]);
    assert.deepEqual(events, []);
  });

  test(platform + 'でキーボードの全画面表示を欄ごとに指定し、入力中に切り替える', () => {
    const {render, frames, fabric, events, commands} = sample(platform);
    const field = (code, value) => [1, code, 1, 8, 0, 16, ...string(value), ...string('入力')];
    const current = () => frames.at(-1).children[0];
    render(field(25, ''));
    const original = current();
    assert.equal(original.props.disableFullscreenUI, undefined);
    fabric.emit(original.handle, 'topChange', {text: '図書', eventCount: 1});
    render(field(265, '図書'));
    assert.equal(current().handle, original.handle);
    assert.equal(current().props.disableFullscreenUI, platform === 'android' ? true : undefined);
    assert.equal(current().props.submitBehavior, 'blurAndSubmit');
    render(field(25, '図書'));
    assert.equal(current().handle, original.handle);
    assert.equal(current().props.disableFullscreenUI, platform === 'android' ? null : undefined);
    assert.deepEqual(commands, []);
    assert.deepEqual(events, [[1, 4, '図書']]);

    for (const kind of [7, 9, 60]) {
      render([...field(240 + kind, '1'), ...string('名前')]);
      assert.equal(current().props.disableFullscreenUI, platform === 'android' ? true : undefined);
      assert.equal(current().props.accessibilityLabel, '名前');
    }
    assert.equal(current().props.submitBehavior, 'newline');
    assert.throws(() => render([1, 243, 1, 0, 0, 16, 0]), /Unknown oxide-native view/);
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で全画面入力を抑えたメモを無効にし、再び入力できる', () => {
    const {render, frames, events, fabric} = sample(platform);
    function draw(code) {
      render([1, code, 1, 0, 0, 16, ...string('本'), ...string('本文'), ...string('メモ')]);
      return frames.at(-1).children[0];
    }
    const locked = draw(420);
    assert.equal(locked.props.editable, false);
    assert.equal(locked.props.disableFullscreenUI, platform === 'android' ? true : undefined);
    fabric.emit(locked.handle, 'topChange', {eventCount: 1, text: '変更'});
    const enabled = draw(320);
    assert.equal(enabled.props.editable, true);
    assert.equal(enabled.props.disableFullscreenUI, platform === 'android' ? true : undefined);
    assert.equal(enabled.props.submitBehavior, 'blurAndSubmit');
    fabric.emit(locked.handle, 'topSubmitEditing', {eventCount: 2, text: '変更'});
    fabric.emit(enabled.handle, 'topChange', {eventCount: 1, text: '追記'});
    assert.deepEqual(events, [[1, 4, '追記']]);
    assert.throws(() => draw(440), /Unknown oxide-native view/);
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で入力先の変更を1回ずつ伝え、入力値と決定キーに干渉しない', () => {
    const {render, frames, events, fabric, commands} = sample(platform);
    const draw = (first = 1005) => {
      render([1, 1, 1, 0, 0, 16, 2,
        first, 2, 0, 0, 16, ...string('本'), ...string('店名'),
        969, 3, 0, 0, 16, ...string(''), ...string('任意'), ...string('メモ')]);
      return frames.at(-1).children[0].children;
    };
    const [a, b] = draw();
    assert.equal(a.props.onFocus, true);
    assert.equal(a.props.onBlur, true);
    const fire = (field, type) => fabric.emit(field.handle, type, {});
    fire(a, 'topFocus');
    fire(a, 'topFocus');
    fabric.emit(a.handle, 'topChange', {text: '本店', eventCount: 1});
    fabric.emit(a.handle, 'topSubmitEditing', {text: '本店', eventCount: 1});
    assert.equal(commands.filter(([, cmd]) => cmd === 'focus').length, 1);
    fire(a, 'topBlur');
    fire(a, 'topBlur');
    fire(b, 'topFocus');
    assert.deepEqual(events, [[2, 14, 1, 0], [2, 4, '本店'], [2, 14, 0, 0], [3, 14, 1, 0]]);
    const [plain, same] = draw(45);
    assert.equal(same.tag, b.tag);
    assert.equal(plain.tag, a.tag);
    assert.ok(!plain.props.onFocus && !plain.props.onBlur);
    fire(plain, 'topFocus');
    fire(b, 'topBlur');
    assert.deepEqual(events.slice(4), [[3, 14, 0, 0]]);
    const [locked] = draw(125);
    assert.notEqual(locked.tag, a.tag);
    fire(locked, 'topFocus');
    fire(a, 'topBlur');
    assert.equal(events.length, 5);
  });

  test(platform + 'でフォーカス通知先の消えた画面に遅れた入力を渡さない', () => {
    const {render, frames, fabric, events} = sample(platform);
    render([1, 965, 1, 0, 0, 16, 0, 0]);
    const old = frames.at(-1).children[0];
    fabric.emit(old.handle, 'topFocus', {});
    render([1, 3, 1, 0, 0, 16, ...string('別画面')]);
    fabric.emit(old.handle, 'topBlur', {});
    fabric.emit(old.handle, 'topFocus', {});
    assert.deepEqual(events, [[1, 14, 1, 0]]);
    for (const bad of [961, 1085, 2881]) {
      assert.throws(() => render([1, bad, 1, 0, 0, 16, 0, 0]), /Unknown oxide-native view/);
    }
  });

  test(platform + 'で行の入れ替え中に入力先を戻してもフォーカスの通知を増やさない', t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const {show, emit, commands, events} = editingRows(platform, 965, true);
    const [a, b] = show(1, 2);
    emit(b, 'topFocus');
    const [kept] = show(2, 1);
    assert.equal(kept.tag, b.tag);
    emit(b, 'topBlur');
    emit(a, 'topFocus');
    emit(a, 'topBlur');
    emit(b, 'topFocus');
    t.mock.timers.tick(1000);
    assert.deepEqual(commands, [[kept, 'focus', []]]);
    assert.deepEqual(events, [[7, 14, 1, 0]]);
    emit(b, 'topBlur');
    assert.deepEqual(events.at(-1), [4, 14, 0, 0]);
  });

  test(platform + 'で入力先を元に戻せなければ実際の移動先を通知する', t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const {show, emit, events} = editingRows(platform, 965, true);
    const [a, b] = show(1, 2);
    emit(b, 'topFocus');
    show(2, 1);
    emit(b, 'topBlur');
    emit(a, 'topFocus');
    t.mock.timers.tick(1000);
    assert.deepEqual(events, [[7, 14, 1, 0], [4, 14, 0, 0], [7, 14, 1, 0]]);
  });
}

function delayedFrame(t) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const old = globalThis.requestAnimationFrame;
  const waiting = [];
  globalThis.requestAnimationFrame = callback => waiting.push(callback);
  t.after(() => {
    if (old) globalThis.requestAnimationFrame = old;
    else delete globalThis.requestAnimationFrame;
  });
  return () => waiting.splice(0).forEach(callback => callback());
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で並べ替え後の入力先が約0.5秒後に戻っても通知は増えない', t => {
    const paint = delayedFrame(t);
    const {show, emit, events} = editingRows(platform, 965, true);
    const [, field] = show(1, 2);
    emit(field, 'topFocus');
    show(2, 1);
    paint();
    t.mock.timers.tick(227);
    emit(field, 'topBlur');
    paint();
    t.mock.timers.tick(537);
    emit(field, 'topFocus');
    t.mock.timers.tick(2000);
    assert.deepEqual(events, [[7, 14, 1, 0]]);
  });

  test(platform + 'で行の移動後に画面更新が遅れても同じ入力欄に一度だけ戻す', t => {
    const paint = delayedFrame(t);
    const {show, emit, commands, events} = editingRows(platform, 965, true);
    const [, field] = show(1, 2);
    emit(field, 'topFocus');
    const [kept] = show(2, 1);
    t.mock.timers.tick(2000);
    emit(field, 'topBlur');
    assert.deepEqual(commands, [[kept, 'focus', []]]);
    emit(field, 'topFocus');
    paint();
    t.mock.timers.tick(2000);
    emit(field, 'topBlur');
    assert.deepEqual(events, [[7, 14, 1, 0], [4, 14, 0, 0]]);
    assert.equal(commands.length, 1);
  });

  test(platform + 'で入力先を戻す画面更新が遅れても同じ欄への通知を増やさない', t => {
    const paint = delayedFrame(t);
    const {show, emit, commands, events} = editingRows(platform, 965, true);
    const [, field] = show(1, 2);
    emit(field, 'topFocus');
    const [kept] = show(2, 1);
    emit(field, 'topBlur');
    t.mock.timers.tick(2000);
    emit(field, 'topFocus');
    paint();
    t.mock.timers.tick(2000);
    assert.deepEqual(commands, [[kept, 'focus', []]]);
    assert.deepEqual(events, [[7, 14, 1, 0]]);
  });

  test(platform + 'で入力先が戻らなければ画面更新後に欄を離れたことを知らせる', t => {
    const paint = delayedFrame(t);
    const {show, emit, events} = editingRows(platform, 965, true);
    const [, field] = show(1, 2);
    emit(field, 'topFocus');
    show(2, 1);
    emit(field, 'topBlur');
    paint();
    t.mock.timers.tick(1000);
    assert.deepEqual(events, [[7, 14, 1, 0], [4, 14, 0, 0]]);
  });

  test(platform + 'で画面更新を待つ間に別の欄に触れたら選び直した入力先を通知する', t => {
    const paint = delayedFrame(t);
    const {show, emit, events} = editingRows(platform, 965, true);
    const [a, b] = show(1, 2);
    emit(b, 'topFocus');
    show(2, 1);
    emit(b, 'topBlur');
    emit(a, 'topTouchStart');
    emit(a, 'topFocus');
    assert.deepEqual(events, [[7, 14, 1, 0], [4, 14, 0, 0], [7, 14, 1, 0]]);
    paint();
    t.mock.timers.tick(2000);
    assert.equal(events.length, 3);
  });
}

test('iOSで入れ替え後の通知が1秒以上遅れても移動直後に入力先を一度だけ戻す', t => {
  const paint = delayedFrame(t);
  const {show, emit, commands} = editingRows('ios', 5, true);
  const [a, b] = show(1, 2);
  emit(b, 'topFocus');
  const [kept] = show(2, 1);
  assert.deepEqual(commands, [[kept, 'focus', []]]);
  paint();
  t.mock.timers.tick(1600);
  emit(b, 'topBlur');
  emit(b, 'topFocus');
  show(2, 1);
  emit(a, 'topTouchStart');
  emit(b, 'topBlur');
  emit(a, 'topFocus');
  assert.equal(commands.length, 1);
});

function* orders(keys) {
  if (!keys.length) yield [];
  for (const key of keys) {
    for (const rest of orders(keys.filter(k => k !== key))) yield [key, ...rest];
  }
}

test('iOSで編集中の行が追い越した行だけを作り直す', () => {
  const {show, emit, commands, events} = editingRows('ios', 965);
  const [a, b, c, d] = show(1, 2, 3, 4);
  emit(c, 'topFocus');
  const [p, q, r, s] = show(2, 3, 1, 4);
  assert.equal(q.tag, c.tag);
  assert.notEqual(r.tag, a.tag);
  assert.equal(p.tag, b.tag);
  assert.equal(s.tag, d.tag);
  emit(a, 'topChange', {eventCount: 1, text: '移動前'});
  emit(c, 'topChange', {eventCount: 1, text: '本屋'});
  assert.deepEqual(commands, []);
  assert.deepEqual(events, [[10, 14, 1, 0], [7, 4, '本屋']]);
  const [u, v, w, x] = show(2, 3, 1, 4);
  assert.deepEqual([u.tag, v.tag, w.tag, x.tag], [p.tag, q.tag, r.tag, s.tag]);
  emit(r, 'topFocus');
  emit(q, 'topBlur');
  emit(r, 'topChange', {eventCount: 1, text: '次の欄'});
  assert.deepEqual(events.at(-1), [10, 4, '次の欄']);
});

test('iOSで挿入と削除を伴う行の交換でも選択中の欄を外さない', () => {
  for (const order of orders([0, 1, 2, 3, 4])) {
    for (const current of [1, 2, 3, 4]) {
      const {show, emit, commands, events} = editingRows('ios', 965);
      const old = show(1, 2, 5, 3, 4);
      const active = old[[1, 2, 5, 3, 4].indexOf(current)];
      emit(active, 'topFocus');
      const next = show(...order);
      const kept = next[order.indexOf(current)];
      assert.equal(kept.tag, active.tag);
      // 表示中の同じ欄を残すには、手前にあった欄をそのまま後ろに挿入しない。
      const later = next.slice(next.indexOf(kept) + 1).map(row => row.tag);
      assert.ok(old.slice(0, old.indexOf(active)).every(row => !later.includes(row.tag)));
      emit(kept, 'topChange', {eventCount: 2, text: '本屋'});
      assert.deepEqual(commands, []);
      assert.deepEqual(events.at(-1), [4 + 3 * order.indexOf(current), 4, '本屋']);
      assert.equal(events.length, 2);
    }
  }
});

for (const platform of ['android', 'ios']) {
  for (const nested of [false, true]) {
    test(platform + (nested ? 'で入れ子の行' : 'で並べ替えた行') + 'の初期選択が編集中の欄を奪わない', () => {
      const {render, frames, commands, fabric} = sample(platform);
      function draw(order, active = true) {
        let id = 1;
        render([1, 1, id, 0, 0, 16, order.length, ...order.flatMap(key => [
          63, ++id, 0, 0, 16, key, 1,
          ...(nested ? [62, ++id, 0, 0, 16, 0, 1] : []),
          key === 1 && active ? 1925 : 5, ++id, 0, 0, 16, 0, ...string('名前'),
        ])]);
        return frames.at(-1).children[0].children.map(row =>
          nested ? row.children[0].children[0] : row.children[0]);
      }
      const [first, second] = draw([1, 2]);
      assert.equal(first.props.autoFocus, true);
      fabric.emit(first.handle, 'topFocus', {});
      fabric.emit(first.handle, 'topBlur', {});
      fabric.emit(second.handle, 'topFocus', {});
      const [editing, previous] = draw([2, 1]);
      assert.equal(editing.tag, second.tag);
      assert.ok(!previous.props.autoFocus);
      assert.deepEqual(commands, []);
      draw([2, 1], false);
      const [, selected] = draw([2, 1]);
      assert.deepEqual(commands, [[selected, 'focus', []]]);
    });
  }
}

for (const platform of ['ios', 'android']) {
  test(platform + 'で見出しと本文を切り替え、読み上げ名とコピーの設定を独立して保つ', () => {
    const {render, frames} = sample(platform);
    const heading = () => frames.at(-1).children[0];
    render([1, 61, 1, 0, 0, 16, ...string('駅前店'), 2, 0]);
    const tag = heading().tag;
    assert.equal(heading().props.accessibilityRole, 'header');
    assert.equal(heading().props.accessible, true);
    assert.ok(!heading().props.selectable);
    assert.ok(!heading().props.numberOfLines);
    render([2, 1, ...string('南口📚')]);
    assert.equal(heading().props.accessibilityRole, 'header');
    assert.equal(heading().children[0].props.text, '南口📚');
    render([5, 69, 1, 0, 0, 16, ...string('B1'), ...string('地下1階'), 1, 3, 2]);
    assert.equal(heading().tag, tag);
    assert.equal(heading().props.accessibilityRole, 'header');
    assert.equal(heading().props.accessibilityLabel, '地下1階');
    assert.equal(heading().props.selectable, true);
    assert.equal(heading().props.ellipsizeMode, 'middle');
    assert.equal(heading().children[0].props.text, 'B1');
    render([5, 61, 1, 0, 0, 16, ...string('住所'), 1, 2]);
    assert.equal(heading().tag, tag);
    assert.equal(heading().props.accessibilityRole, null);
    assert.equal(heading().props.accessibilityLabel, null);
    assert.equal(heading().props.selectable, true);
    assert.equal(heading().props.numberOfLines, 2);
    render([5, 67, 1, 0, 0, 16, ...string('図書館'), 2, 1]);
    assert.equal(heading().props.accessibilityRole, 'header');
    assert.equal(heading().props.ellipsizeMode, 'head');
    assert.equal(heading().props.selectable, null);
    render([5, 3, 1, 0, 0, 16, ...string('住所')]);
    assert.equal(heading().props.accessibilityRole, null);
    assert.equal(heading().props.accessible, platform === 'ios' ? true : null);
    assert.equal(heading().children[0].props.text, '住所');
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で文字、番号、メモ、検索に入力上限を指定し、解除しても入力先を保つ', () => {
    const {render, frames, commands, fabric, events} = sample(platform);
    function draw(max) {
      const fields = [5, 7, 9, 60, 65].flatMap((kind, i) => [
        (max ? 3840 : 0) + kind, i + 2, 0, 0, 16,
        ...string(''), ...string('欄' + i), ...(kind === 5 ? [] : string('名前' + i)),
        ...(max ? [max + i] : []),
      ]);
      render([1, 1, 1, 0, 0, 16, 5, ...fields]);
      return frames.at(-1).children[0].children;
    }
    const fields = draw(0);
    assert.ok(fields.every(item => item.props.maxLength === undefined));
    fabric.emit(fields[1].handle, 'topFocus', {});
    for (const n of [4, 1, 0]) {
      const current = draw(n);
      assert.deepEqual(current.map(item => item.tag), fields.map(item => item.tag));
      assert.deepEqual(current.map(item => item.props.maxLength), fields.map((_, i) => n ? n + i : null));
    }
    assert.deepEqual(commands, []);
    assert.deepEqual(events, []);
  });

  test(platform + 'で既存の値が入力上限を超えても切り捨てず、削除に合わせて上限を戻す', () => {
    const {render, frames, commands, fabric, events} = sample(platform);
    const draw = (n, value) => render([1, 3845, 1, 0, 0, 16, ...string(value), ...string('番号'), n]);
    const field = () => frames.at(-1).children[0];
    draw(3, '東京📚1');
    const original = field();
    assert.equal(original.props.text, '東京📚1');
    assert.equal(original.props.maxLength, 5);
    const edit = (text, eventCount) => fabric.emit(original.handle, 'topChange', {text, eventCount});
    edit('東京📚', 1);
    assert.equal(field().props.maxLength, 4);
    draw(2, '東京📚');
    assert.equal(field().props.maxLength, 4);
    edit('東京', 2);
    assert.equal(field().props.maxLength, 2);
    assert.deepEqual(events, [[1, 4, '東京📚'], [1, 4, '東京']]);
    assert.deepEqual(commands, []);
    render([3, 1, ...string('01234')]);
    assert.equal(field().props.maxLength, 5);
    render([3, 1, ...string('01')]);
    assert.equal(field().props.maxLength, 2);
    assert.equal(field().tag, original.tag);
    assert.deepEqual(commands.map(c => c[2]), [[2, '01234', 5, 5], [2, '01', 2, 2]]);
  });

  test(platform + 'で入力欄以外や範囲外の入力上限を退ける', () => {
    const {render} = sample(platform);
    const draw = (kind, n) => render([1, 3840 + kind, 1, 0, 0, 16, 0, 0, n]);
    for (const n of [-1, 0, 1.5, NaN, 65536]) {
      assert.throws(() => draw(5, n), /Invalid oxide-native input length/);
    }
    assert.throws(() => draw(3, 8), /Unknown oxide-native view/);
    assert.throws(() => render([1, 3845, 1, 0, 0, 16, 0, 0]), /Incomplete oxide-native changes/);
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で入力の用途に合わせてキーボードを選び、上限と確定キーの指定を保つ', () => {
    const {render, frames, fabric, commands} = sample(platform);
    const keyboards = ['number-pad', 'decimal-pad', 'phone-pad', 'email-address', 'url'];
    const fields = keyboards.flatMap((_, i) => [
      (i + 1) * 7680 + 3840 + 40 + 9, i + 2, 0, 0, 16,
      ...string(''), ...string('例'), ...string('入力' + i), 15,
    ]);
    render([1, 1, 1, 0, 0, 16, keyboards.length, ...fields]);
    const nodes = frames.at(-1).children[0].children;
    if (platform === 'android') keyboards[4] = 'default';
    assert.deepEqual(nodes.map(item => item.props.keyboardType), keyboards);
    for (const [i, node] of nodes.entries()) {
      assert.equal(node.props.accessibilityLabel, '入力' + i);
      assert.equal(node.props.autoCapitalize, 'none');
      assert.equal(node.props.autoCorrect, false);
      assert.equal(node.props.maxLength, 15);
      if (i + 1 < nodes.length) {
        assert.equal(node.props.returnKeyType, 'next');
        assert.equal(node.props.submitBehavior, 'submit');
      }
    }
    fabric.emit(nodes[0].handle, 'topFocus', {});
    fabric.emit(nodes[0].handle, 'topSubmitEditing', {text: '', eventCount: 0});
    assert.ok(commands.some(([, command]) => command === 'focus'));
  });

  test(platform + 'で番号の先頭の0を残してキーボードを変更し、元に戻せる', () => {
    const {render, frames, fabric, events} = sample(platform);
    function draw(choice) {
      render([1, choice * 7680 + 7, 1, 0, 0, 16, ...string('00012'), ...string('例'), ...string('会員番号')]);
      return frames.at(-1).children[0];
    }
    const original = draw(0);
    const digits = draw(1);
    assert.equal(digits.props.keyboardType, 'number-pad');
    if (platform === 'ios') assert.equal(digits.props.returnKeyType, 'done');
    assert.equal(digits.handle.value, '00012');
    assert.equal(draw(1).handle, digits.handle);
    const plain = draw(0);
    assert.equal(plain.props.keyboardType ?? null, original.props.keyboardType ?? null);
    assert.equal(plain.handle.value, '00012');
    if (digits.handle !== plain.handle) {
      fabric.emit(digits.handle, 'topChange', {text: 'stale', eventCount: 1});
      assert.equal(events.length, 0);
    }
    fabric.emit(plain.handle, 'topChange', {text: '000123', eventCount: 1});
    assert.equal(plain.handle.value, '000123');
  });

  test(platform + 'で不明なキーボードや複数行とボタンへの指定は受け付けない', () => {
    const {render} = sample(platform);
    for (const tag of [6 * 7680 + 5, 7680 + 60, 7680 + 4, 7680 + 1]) {
      assert.throws(() => render([1, tag, 1, 0, 0, 16, 0, 0]), /Unknown oxide-native view/);
    }
  });
}

test('Androidで小数から数字に変えるとき、入力中の欄だけを作り直して選択を保つ', () => {
  const {render, frames, fabric, commands, events} = sample('android');
  function draw(choice) {
    render([1, 1, 1, 0, 0, 16, 2,
      965 + choice * 7680, 2, 0, 0, 16, ...string('005'), ...string('番号'),
      5, 3, 0, 0, 16, 0, ...string('名前')]);
    return frames.at(-1).children[0].children;
  }
  const [decimal, name] = draw(2);
  fabric.emit(decimal.handle, 'topFocus', {});
  const [digits, same] = draw(1);
  assert.notEqual(digits.tag, decimal.tag);
  assert.equal(same.tag, name.tag);
  assert.deepEqual(commands, [[digits, 'focus', []]]);
  assert.equal(digits.props.text, '005');
  fabric.emit(decimal.handle, 'topBlur', {});
  fabric.emit(decimal.handle, 'topChange', {text: '0.5', eventCount: 1});
  fabric.emit(digits.handle, 'topFocus', {});
  assert.equal(draw(1)[0].tag, digits.tag);
  assert.deepEqual(events, [[2, 14, 1, 0]]);
  fabric.emit(digits.handle, 'topBlur', {});
  assert.deepEqual(events.at(-1), [2, 14, 0, 0]);
  const [email] = draw(4);
  assert.notEqual(email.tag, digits.tag);
  assert.equal(commands.length, 1);
});

test('Androidでキーボードと入力先を同時に変更したら、新しい入力先を優先する', () => {
  const {render, frames, fabric, commands} = sample('android');
  function show(change) {
    render([1, 1, 1, 0, 0, 16, 2,
      5 + (change ? 0 : 4 * 7680), 2, 0, 0, 16, 0, ...string('名前'),
      5 + (change ? 1920 : 0), 3, 0, 0, 16, 0, ...string('電話')]);
    return frames.at(-1).children[0].children;
  }
  const [name] = show(false);
  fabric.emit(name.handle, 'topFocus', {});
  const [other, phone] = show(true);
  assert.notEqual(name.tag, other.tag);
  assert.deepEqual(commands, [[phone, 'focus', []]]);
});

function pasteField(platform, value, limit, replace) {
  const {render, frames, commands, fabric, events} = sample(platform, replace);
  const draw = (max, text) => render([1, max ? 3845 : 5, 1, 0, 0, 16, ...string(text), ...string('店名'), ...(max ? [max] : [])]);
  draw(limit, value);
  const item = frames.at(-1).children[0];
  const send = (name, data = {}) => fabric.emit(item.handle, name, data);
  send('topFocus');
  const change = (text, start, eventCount = 1, end = start) => {
    const update = {eventCount, text, selection: {start, end}};
    send('topChange', update);
    send('topSelectionChange', update);
    return (pos, finish = pos) => send('topSelectionChange', {...update, selection: {start: pos, end: finish}});
  };
  return {change, draw, commands, events, send, render};
}

test('iOSで上限付きの欄に貼り付けた直後だけ、挿入前に戻されたカーソルを直す', () => {
  for (const [old, text, start, end] of [['', '東京📚本店A', 0, 7], ['朝夜', '朝東京📚夜', 1, 5]]) {
    const {change, commands, events} = pasteField('ios', old, 8);
    const move = change(text, end);
    assert.deepEqual(commands, []);
    move(start);
    move(start);
    assert.deepEqual(commands.map(c => c.slice(1)), [['setTextAndSelection', [1, null, end, end]]]);
    assert.deepEqual(events, [[1, 4, text]]);
  }
});

test('入力後のタップ、選択、変換、フォーカス移動ではカーソルを戻さない', () => {
  for (const mode of ['tap', 'select', 'middle', 'typing', 'mark', 'blur', 'clear', 'draft', 'disableLimit']) {
    const {change, commands, send, draw, render} = pasteField('ios', '', 6);
    if (mode === 'typing') send('topKeyPress', {eventCount: 0, key: '東京'});
    const move = change('東京', 2, 1, mode === 'mark' ? 1 : 2);
    if (mode === 'tap') send('topTouchStart');
    if (mode === 'select') move(0, 2);
    if (mode === 'middle') move(1);
    if (mode === 'blur') { send('topBlur'); send('topFocus'); }
    if (mode === 'draft') change('東京1', 3, 2);
    if (mode === 'clear') render([3, 1, ...string('')]);
    if (mode === 'disableLimit') draw(0, '東京');
    const before = commands.length;
    move(0);
    assert.equal(commands.length, before, mode);
  }
});

test('iOSの入力上限がない欄とAndroidの欄では、貼り付け後の移動を変えない', () => {
  for (const [os, max] of [['android', 6], ['ios', 0]]) {
    const {change, commands} = pasteField(os, '', max);
    change('東京', 2)(0);
    assert.deepEqual(commands, []);
  }
});

test('iOSで前の編集や後から届いた選択の通知では位置を直さない', async () => {
  const {change, commands} = pasteField('ios', '', 6);
  const move = change('東京', 2);
  await new Promise(resolve => setTimeout(resolve, 5));
  move(0);
  assert.deepEqual(commands, []);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で次の欄をロックしても入力中の番号を保ち、決定キーの表示を変える', () => {
    for (const layout of [0, 1, 2, 3, 4, 5]) {
      const {frames, render, commands, fabric, events} = sample(platform);
      const draw = locked => {
        render([1, 1, 1, 0, 0, 16, 2,
          layout * 7680 + 960 + 40 + 7, 2, 0, 0, 16, ...string('00012'), ...string('例'), ...string('番号'),
          locked ? 125 : 5, 3, 0, 0, 16, 0, ...string('名前')]);
        return frames.at(-1).children[0].children[0];
      };
      const original = draw(false);
      assert.equal(original.props.returnKeyType, 'next');
      fabric.emit(original.handle, 'topFocus', {});
      const locked = draw(true);
      const toolbar = platform === 'ios' && [1, 2, 3].includes(layout);
      assert.equal(locked.tag !== original.tag, toolbar);
      assert.equal(locked.props.returnKeyType ?? null, platform === 'ios' && layout ? 'done' : null);
      assert.equal(locked.handle.value, '00012');
      assert.equal(draw(true).tag, locked.tag);
      if (toolbar) {
        fabric.emit(original.handle, 'topBlur', {});
        fabric.emit(locked.handle, 'topFocus', {});
      }
      const restored = draw(false);
      assert.equal(restored.props.returnKeyType, 'next');
      assert.equal(restored.tag !== locked.tag, toolbar);
      assert.equal(restored.handle.value, '00012');
      if (toolbar) {
        fabric.emit(restored.handle, 'topFocus', {});
        assert.deepEqual(commands, [[locked, 'focus', []], [restored, 'focus', []]]);
      } else {
        assert.deepEqual(commands, []);
      }
      assert.deepEqual(events, [[2, 14, 1, 0]]);
      fabric.emit(restored.handle, 'topSubmitEditing', {text: '00012', eventCount: 0});
      assert.equal(commands.at(-1)[0].props.placeholder, '名前');
    }
  });
}

function longForm() {
  const app = sample('ios');
  app.render([
    1, 6, 1, 0, 16, 16, 5, 2,
    45, 2, 0, 0, 16, 0, ...string('名前'),
    1, 3, 0, 8, 16, 1,
    5, 4, 0, 0, 16, 0, ...string('住所'),
  ]);
  const list = app.frames[0].children[0];
  const content = list.children[0];
  const first = content.children[0];
  const last = content.children[1].children[0];
  const geometry = {offset: 0, height: 240, top: 70, last: 320};
  app.fabric.measure = (node, complete) => {
    const {offset, height, top} = geometry;
    const origin = top - offset;
    const bounds = node.tag === list.tag ? [top, height] : node.tag === content.tag ? [origin, 600]
      : node.tag === first.tag ? [origin + 16, 44] : [origin + geometry.last, 46];
    complete(0, 0, 250, bounds[1], 10, bounds[0]);
  };
  return {...app, geometry, list, first, last};
}

test('iOSで画面外の次の欄に進んだら、末尾まで表示して上の欄にも戻れる', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {fabric, commands, first, last, list, geometry} = longForm();
  fabric.emit(first.handle, 'topFocus', {});
  t.mock.timers.tick(500);
  assert.deepEqual(commands, []);
  fabric.emit(first.handle, 'topSubmitEditing', {text: '', eventCount: 0});
  assert.equal(commands[0][0].tag, last.tag);
  fabric.emit(last.handle, 'topFocus', {});
  t.mock.timers.tick(500);
  assert.deepEqual(commands.slice(1), [[list, 'scrollTo', [0, 126, false]]]);
  geometry.offset = 126;
  fabric.emit(first.handle, 'topFocus', {});
  t.mock.timers.tick(500);
  assert.deepEqual(commands[2], [list, 'scrollTo', [0, 16, false]]);
});

test('iOSでキーボードが高くなり、編集中の欄が隠れた分だけスクロールする', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {fabric, commands, fitKeyboard, last, list, geometry} = longForm();
  geometry.height = 390;
  geometry.offset = 44;
  fabric.emit(last.handle, 'topFocus', {});
  t.mock.timers.tick(500);
  assert.deepEqual(commands, []);
  geometry.height = 280;
  fitKeyboard(350);
  t.mock.timers.tick(500);
  assert.deepEqual(commands, [[list, 'scrollTo', [0, 86, false]]]);
  geometry.offset = 86;
  fabric.emit(last.handle, 'topChange', {text:'東京', eventCount:1});
  fitKeyboard(350);
  fitKeyboard(null);
  t.mock.timers.tick(500);
  assert.equal(commands.length, 1);
});

test('iOSで選択を外した欄や、別画面に移った後は一覧を動かさない', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {fabric, render, commands, first, last} = longForm();
  fabric.emit(last.handle, 'topFocus', {});
  fabric.emit(last.handle, 'topBlur', {});
  t.mock.timers.tick(500);
  fabric.emit(last.handle, 'topFocus', {});
  fabric.emit(first.handle, 'topFocus', {});
  t.mock.timers.tick(500);
  fabric.emit(last.handle, 'topFocus', {});
  render([1, 3, 1, 0, 0, 16, ...string('次の画面')]);
  t.mock.timers.tick(500);
  assert.deepEqual(commands, []);
});

for (const platform of ['ios', 'android']) {
  test(platform + 'で最上位の列を伸ばしたとき、短い入力例でも欄に画面幅を使う', () => {
    const {render, frames} = sample(platform);
    const field = [5, 2, 0, 0, 16, 0, ...string('名')];
    const draw = (kind, align) => {
      render([1, kind, 1, 18, 12, 16, 0, align, -1, -1, -1, 0, 0,
        ...(kind === 72 || kind === 73 ? [97] : []), 1, ...field]);
      return frames.at(-1).children[0];
    };
    for (const kind of [11, 72]) {
      assert.equal(draw(kind, 0).props.alignSelf, undefined);
      assert.equal(draw(kind, 1).props.alignSelf, undefined);
      const column = draw(kind, 2);
      assert.equal(column.props.alignSelf, 'stretch');
      assert.equal(column.props.alignItems, 'stretch');
      assert.equal(column.props.flex, undefined);
      assert.equal(column.props.padding, 18);
      assert.equal(column.children[0].props.placeholder, '名');
      assert.equal(draw(kind, 0).props.alignSelf, null);
    }
    for (const kind of [12, 73]) assert.equal(draw(kind, 2).props.alignSelf, undefined);
  });

  test(platform + 'で子の列だけを伸ばしたとき、外側の配置に従う', () => {
    const {render, frames} = sample(platform);
    render([1, 2, 1, 0, 0, 16, 1,
      11, 2, 0, 0, 16, 0, 2, -1, -1, -1, 0, 0, 1, 5, 3, 0, 0, 16, 0, ...string('名')]);
    const nested = frames.at(-1).children[0].children[0];
    assert.equal(nested.props.alignItems, 'stretch');
    assert.equal(nested.props.alignSelf, undefined);
  });
}

for (const platform of ['ios', 'android']) {
  test(platform + 'で見出し、ボタン、入力欄と画像をテスト用IDで選び、表示と読み上げを保つ', () => {
    const {render, frames, fabric, events} = sample(platform, null, () => ({uri: 'asset:mark'}));
    const tag = name => [0, ...string(name)];
    render([1, ...tag('form'), 6, 1, 0, 12, 16, 7, 4,
      ...tag('title'), 61, 2, 0, 0, 20, ...string('登録'), 2, 0,
      ...tag('number'), 7680 + 3840 + 7, 3, 0, 0, 16, 0, ...string('例'), ...string('会員番号'), 6,
      ...tag('save'), 8, 4, 0, 0, 16, ...string('+'), ...string('保存'), -1, -1, 0,
      ...tag('mark'), 64, 5, 0, 0, 16, 24, 24, ...string('logo'), ...string('印')]);
    const scroll = frames[0].children[0];
    const content = scroll.children[0];
    const [title, number, button, image] = content.children;
    assert.equal(scroll.props.testID, 'form');
    assert.equal(content.props.testID, undefined);
    assert.deepEqual(content.children.map(n => n.props.testID), ['title', 'number', 'save', 'mark']);
    assert.equal(title.children[0].props.text, '登録');
    assert.equal(title.props.accessibilityRole, 'header');
    assert.equal(number.props.keyboardType, 'number-pad');
    assert.equal(number.props.maxLength, 6);
    assert.equal(number.props.accessibilityLabel, '会員番号');
    assert.equal(button.props.accessibilityLabel, '保存');
    assert.equal(button.children[0].props.testID, undefined);
    assert.equal(image.props.accessibilityLabel, '印');
    fabric.emit(number.handle, 'topChange', {eventCount: 1, text: '001'});
    assert.deepEqual(events, [[3, 4, '001']]);
  });

  test(platform + 'でテスト用IDを追加、置換、削除しても入力先と文字を保つ', () => {
    const {render, frames, commands, fabric} = sample(platform);
    const draw = (id, value) => {
      render([1, ...(id ? [0, ...string(id)] : []), 5, 1, 0, 0, 16, ...string(value), ...string('検索')]);
      return frames.at(-1).children[0];
    };
    const before = draw('', '');
    fabric.emit(before.handle, 'topFocus', {});
    fabric.emit(before.handle, 'topChange', {eventCount: 1, text: '東京都'});
    for (const id of ['shop', '支店📚', '']) {
      const field = draw(id, '東京都');
      assert.equal(field.props.testID, id || null);
      assert.equal(field.tag, before.tag);
      assert.equal(field.handle.value, '東京都');
    }
    assert.deepEqual(commands, []);
  });

  test(platform + 'でボタンと文章の差分にテスト用IDを反映する', () => {
    const {render, frames} = sample(platform);
    const header = (name, tag, index) => [...(name ? [0, ...string(name)] : []), tag, index, 0, 0, 16];
    const title = id => [...header(id, 3, 2), ...string('名前')];
    const action = id => [...header(id, 8, 3), ...string('確認'), ...string('進む'), -1, 1, 0];
    render([1, ...header('panel', 1, 1), 2, ...title('title'), ...action('check')]);
    for (const [label, next] of [['name','continue'],['','']]) {
      render([5, ...title(label), 5, ...action(next)]);
      const col = frames.at(-1).children[0];
      assert.equal(col.props.testID, 'panel');
      assert.equal(col.children[0].props.testID, label || null);
      assert.equal(col.children[1].props.testID, next || null);
      assert.equal(col.children[1].props.accessibilityLabel, '進む');
      assert.equal(col.children[1].props.accessibilityState.selected, true);
    }
  });
}

test('Androidで数字キーの切り替え中に隣の欄を経由しても、同じ欄に戻れば移動を通知しない', t => {
  const paint = delayedFrame(t);
  for (const end of ['戻る', 'タップ', '移動', '離れる']) {
    const {render, frames, fabric, commands, events} = sample('android');
    function draw(decimal) {
      render([1, 1, 1, 0, 0, 16, 2,
        965 + (decimal ? 15360 : 7680), 2, 0, 0, 16, ...string(decimal ? '0' : '0314'), ...string('受付番号'),
        965, 3, 0, 0, 16, ...string('0315'), ...string('台帳番号')]);
      return frames.at(-1).children[0].children;
    }
    const [old] = draw(false);
    fabric.emit(old.handle, 'topFocus', {});
    fabric.emit(old.handle, 'topChange', {text: '0', eventCount: 1});
    const [field, neighbor] = draw(true);
    assert.notEqual(field.tag, old.tag);
    assert.deepEqual(commands, [[field, 'focus', []]]);
    fabric.emit(old.handle, 'topBlur', {});
    fabric.emit(neighbor.handle, 'topFocus', {});
    t.mock.timers.tick(1500);
    const expected = [[2, 14, 1, 0], [2, 4, '0']];
    assert.deepEqual(events, expected);
    paint();
    if (end === '戻る' || end === '離れる') fabric.emit(neighbor.handle, 'topBlur', {});
    if (end === '戻る') {
      fabric.emit(field.handle, 'topFocus', {});
      fabric.emit(field.handle, 'topChange', {text: '09', eventCount: 1});
      expected.push([2, 4, '09']);
    } else {
      expected.push([2, 14, 0, 0]);
      if (end !== '離れる') expected.push([3, 14, 1, 0]);
      if (end === 'タップ') {
        fabric.emit(neighbor.handle, 'topTouchStart', {});
        assert.deepEqual(events, expected);
      }
    }
    t.mock.timers.tick(1000);
    assert.deepEqual(events, expected, end);
    assert.equal(commands.length, 1);
  }
});
