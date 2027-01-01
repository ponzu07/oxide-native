'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createSession} = require('../src/session');

function editor({broken = false, empty = false} = {}) {
  let value = '元の内容';
  let disk = empty ? null : JSON.stringify(value);
  let stored = false;
  let unavailable = false;
  let converted = 0;
  const errors = [];
  const writes = [];
  const storage = {
    key: 'card',
    read() {
      if (unavailable) throw new Error('読み込めません');
      return disk;
    },
    write(json) {
      if (!stored) throw new Error('保存できません');
      disk = json;
      writes.push(JSON.parse(json));
    },
    onError: action => errors.push(action),
  };
  const app = {
    start: () => [1],
    load(data) { value = JSON.parse(data); return [1]; },
    save: () => new Uint8Array([1]),
    restore: () => [1],
    store() {
      converted++;
      if (broken) throw new Error('変換できません');
      return JSON.stringify(value);
    },
    change(id, text) {
      value = text;
      return [4];
    },
    event(id, phase) { return phase === 14 ? [4] : [1]; },
  };
  const session = createSession(app, storage, () => {});
  session.start();
  return {
    session, storage, app, writes, errors,
    type: text => session.dispatch(1, 4, text),
    accept: () => session.dispatch(1, 5, 0, 0),
    recover() { stored = true; unavailable = false; },
    lock() { unavailable = true; },
    failEncoding(next) { broken = next; },
    outside(text) { disk = JSON.stringify(text); },
    display: () => value,
    conversions: () => converted,
  };
}

for (const step of ['入力中', '復帰', '画面の再作成', '再読み込み']) {
  test(step + 'に再保存するのは直前に確定した内容だけ', () => {
    const screen = editor();
    const {session, app, type, accept, recover, display, writes, errors, conversions} = screen;
    type('確定📚');
    accept();
    const count = conversions();
    if (step === '入力中') recover();
    type('書きかけ');
    if (step === '再読み込み') session.replace({...app});
    recover();
    if (step === '画面の再作成') session.start();
    session.retry();
    session.retry();
    assert.deepEqual(writes, ['確定📚']);
    assert.equal(display(), '書きかけ');
    assert.deepEqual(errors, ['write']);
    assert.equal(conversions(), count);
    accept();
    assert.deepEqual(writes, ['確定📚', '書きかけ']);
  });
}

test('未確定の入力を保存しない欄では復帰とフォーカス移動で下書きを書き込まない', () => {
  const {session, app, type, accept, recover, lock, writes} = editor();
  lock();
  session.replace({...app});
  type('未確定');
  recover();
  session.dispatch(1, 14, 0, 0);
  session.retry();
  assert.deepEqual(writes, []);
  accept();
  assert.deepEqual(writes, ['未確定']);
});

test('保留中に確定し直した内容は、読み込みが復旧したときに最後の1件だけ書く', () => {
  const {session, type, accept, recover, lock, writes} = editor();
  type('初稿');
  accept();
  lock();
  type('確定後の修正');
  accept();
  type('別の下書き');
  recover();
  session.retry();
  assert.deepEqual(writes, ['確定後の修正']);
});

test('保存の保留中に端末側で更新されたら確定内容も下書きも再保存しない', () => {
  const {session, type, accept, recover, outside, writes} = editor();
  type('初稿');
  accept();
  type('書きかけ');
  outside('別の編集');
  recover();
  session.retry();
  assert.deepEqual(writes, []);
});

test('書き込み失敗後に新しい確定内容を変換できなければ、古い内容を再試行しない', () => {
  const {session, type, accept, failEncoding, recover, writes} = editor();
  type('初稿');
  accept();
  type('修正');
  failEncoding(true);
  accept();
  recover();
  session.retry();
  assert.deepEqual(writes, []);
  failEncoding(false);
  session.retry();
  assert.deepEqual(writes, ['修正']);
});

test('自動保存する欄は復帰までに入力した文字をすべて残す', () => {
  const {session, storage, type, recover, writes} = editor();
  storage.saveOnEdit = true;
  type('図');
  type('図書館📚');
  recover();
  session.retry();
  assert.deepEqual(writes, ['図書館📚']);
});

test('変換が次の入力前に復旧したら、確定した時点の文字だけを再保存する', () => {
  const {session, type, accept, recover, failEncoding, writes, display} = editor();
  type('最初');
  failEncoding(true);
  accept();
  recover();
  failEncoding(false);
  type('途中');
  session.retry();
  assert.deepEqual(writes, ['最初']);
  assert.equal(display(), '途中');
});

test('変換できないまま次の下書きが始まったら、次に確定するまで書き込まない', () => {
  const {session, type, accept, recover, failEncoding, writes, errors} = editor();
  type('初稿');
  accept();
  type('更新');
  failEncoding(true);
  accept();
  type('途中');
  recover();
  failEncoding(false);
  session.retry();
  session.start();
  type('書きかけ');
  assert.deepEqual(writes, []);
  accept();
  assert.deepEqual(writes, ['書きかけ']);
  assert.deepEqual(errors, ['write']);
});

test('変換の復旧直後に端末を読めなければ作り直した内容を次回使う', () => {
  const {session, type, accept, recover, lock, failEncoding, writes} = editor();
  type('修正');
  failEncoding(true);
  accept();
  lock();
  failEncoding(false);
  session.retry();
  type('途中');
  recover();
  session.retry();
  assert.deepEqual(writes, ['修正']);
});

for (const step of ['入力中', '再試行の成功後']) {
  test(step + 'に開発中の画面を再読み込みしても、今の下書きを次に確定したときに保存する', () => {
    const {session, app, type, accept, recover, writes, display} = editor();
    const saved = [];
    if (step === '再試行の成功後') {
      type('確定');
      accept();
      saved.push('確定');
    }
    recover();
    type('次の内容');
    assert.deepEqual(writes, saved);
    session.replace({...app});
    session.retry();
    assert.equal(display(), '次の内容');
    assert.deepEqual(writes, saved);
    accept();
    assert.deepEqual(writes, [...saved, '次の内容']);
  });
}

for (const empty of [false, true]) {
  for (const step of ['そのまま', '復帰後に', '画面の再作成後に', '再読み込み後に', '追加の入力後に']) {
    test('起動時の変換失敗後、' + step + '確定した入力を' + (empty ? '新規保存' : '更新'), () => {
      const {session, app, writes, errors, type, accept, failEncoding, recover} = editor({broken: true, empty});
      type('図書館📚');
      recover();
      failEncoding(false);
      if (step === '復帰後に') session.retry();
      if (step === '画面の再作成後に') session.start();
      if (step === '再読み込み後に') session.replace({...app});
      if (step === '追加の入力後に') type('図書館📚別館');
      assert.deepEqual(writes, []);
      accept();
      session.retry();
      assert.deepEqual(writes, [step === '追加の入力後に' ? '図書館📚別館' : '図書館📚']);
      assert.deepEqual(errors, ['write']);
    });
  }
}

for (const empty of [false, true]) {
  const label = empty ? '新規保存' : '更新';

  test('変換エラー中の初入力でも自動保存の復帰時に' + label, () => {
    const {session, storage, type, failEncoding, recover, writes, errors} = editor({broken: true, empty});
    storage.saveOnEdit = true;
    type('本');
    type('本館🗃️');
    failEncoding(false);
    recover();
    session.retry();
    session.retry();
    assert.deepEqual(writes, ['本館🗃️']);
    assert.deepEqual(errors, ['write']);
  });

  test('初回の変換失敗中に端末側が変わったら' + label + 'を保留して再起動時に読み直す', () => {
    const {session, type, accept, failEncoding, recover, outside, display, writes} = editor({broken: true, empty});
    type('入力中');
    outside('端末の更新');
    failEncoding(false);
    recover();
    accept();
    session.retry();
    assert.deepEqual(writes, []);
    assert.equal(display(), '入力中');
    session.start();
    assert.equal(display(), '端末の更新');
    assert.deepEqual(writes, []);
    type('最新の編集');
    accept();
    assert.deepEqual(writes, ['最新の編集']);
  });
}

test('保存用の変換が復旧しても、通知で届いた読取候補は確定まで画面に残す', () => {
  for (const saveOnEdit of [true, false]) {
    const {session, storage, type, accept, failEncoding, recover, writes, display} = editor();
    type('確定0012');
    failEncoding(true);
    accept();
    storage.saveOnEdit = saveOnEdit;
    recover();
    failEncoding(false);
    session.dispatch(0, 4, '読取候補000314159');
    session.retry();
    assert.equal(display(), '読取候補000314159');
    assert.deepEqual(writes, ['確定0012']);
    accept();
    assert.deepEqual(writes, ['確定0012', '読取候補000314159']);
  }
});

test('変換できない間に初めて届いた候補は、復帰後に確定したときに保存する', () => {
  for (const empty of [true, false]) {
    const {session, accept, failEncoding, recover, writes} = editor({broken: true, empty});
    session.dispatch(0, 4, '書店📚');
    recover();
    failEncoding(false);
    session.retry();
    assert.deepEqual(writes, []);
    accept();
    assert.deepEqual(writes, ['書店📚']);
  }
});

test('変換できないまま通知やボタンで候補を入れ替えたときは次の確定を待つ', () => {
  for (const action of ['通知', 'ボタン']) {
    const {app, session, type, accept, failEncoding, recover, writes, display} = editor();
    type('前の番号');
    failEncoding(true);
    accept();
    if (action === '通知') {
      session.dispatch(0, 4, '新しい候補');
    } else {
      const event = app.event;
      app.event = (id, phase) => phase === 2 ? app.change(id, '新しい候補') : event(id, phase);
      session.dispatch(3, 2, 0, 0);
    }
    recover();
    failEncoding(false);
    session.retry();
    session.start();
    assert.equal(display(), '新しい候補');
    assert.deepEqual(writes, []);
    accept();
    assert.deepEqual(writes, ['新しい候補']);
  }
});

test('再読み込み時だけ変換できた確定内容を次の下書きと分けて保つ', () => {
  for (const empty of [true, false]) {
    for (const external of [false, true]) {
      const {app, session, writes, display, type, accept, failEncoding, recover, outside} = editor({empty});
      type('確定した内容');
      failEncoding(true);
      accept();
      recover();
      failEncoding(false);
      session.replace({...app});
      assert.deepEqual(writes, []);
      if (external) outside('別の更新');
      failEncoding(true);
      type('次の下書き');
      failEncoding(false);
      session.retry();
      session.retry();
      assert.equal(display(), '次の下書き');
      assert.deepEqual(writes, external ? [] : ['確定した内容']);
    }
  }
});

test('変換が復旧する前に入力した下書きは再読み込み後も確定を待つ', () => {
  const {app, session, writes, type, accept, failEncoding, recover} = editor();
  type('初回');
  failEncoding(true);
  accept();
  type('下書き');
  recover();
  failEncoding(false);
  session.replace({...app});
  session.retry();
  assert.deepEqual(writes, []);
  accept();
  assert.deepEqual(writes, ['下書き']);
});
