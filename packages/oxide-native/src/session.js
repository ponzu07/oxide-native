'use strict';

const {UP, CHANGE, SUBMIT, END_REACHED, REMOUNT, SKIP_STORE} = require('./protocol');
const updates = new Set([UP, CHANGE, SUBMIT, END_REACHED]);
const unreadable = Symbol();

exports.createSession = function createSession(app, storage, render) {
  let source;
  let last;
  let pending;
  let writable = false;
  let writeFailed = false;

  function read() {
    if (!storage) return null;
    try {
      return storage.read() ?? null;
    } catch (error) {
      storage.onError('read', error);
      return unreadable;
    }
  }

  function start(data = read()) {
    source = data;
    pending = undefined;
    writable = !!storage && data !== unreadable;
    writeFailed = false;
    let initial;
    if (writable && data !== null) {
      try {
        initial = app.load(data);
        if (!initial.length) throw new Error('Invalid stored data');
      } catch (error) {
        // 読み込めなかったデータを初期状態で上書きしない。
        writable = false;
        storage.onError('read', error);
      }
    }
    render(initial?.length ? initial : app.start(), true);
    sync(true);
  }

  function sync(resetBaseline = false) {
    if (!writable) return;
    if (resetBaseline) last = undefined;
    try {
      const json = app.store();
      if (!json) throw new Error('The Rust app did not produce JSON for storage.');
      // 例外の直前に書き込まれていたら、その内容を基準に取り消しや再試行を判定する。
      if (pending !== undefined && storage.read() === pending) {
        last = source = pending;
      }
      if (last !== undefined && json !== last) {
        pending = json;
        storage.write(json);
        source = json;
      }
      pending = undefined;
      last = json;
      writeFailed = false;
    } catch (error) {
      if (!writeFailed) storage.onError('write', error);
      writeFailed = true;
    }
  }

  return {
    start() {
      if (writeFailed && last !== undefined) {
        let changes = app.event(0, REMOUNT, 0, 0);
        // 古いRustアプリでは書き込み待ちのJSONから復元する。
        if (!changes.length && pending) changes = app.load(pending);
        if (changes.length) {
          render(changes, true);
          sync();
          return;
        }
      }
      start();
    },
    retry() {
      if (writeFailed) sync();
    },
    replace(next, nextStorage = storage) {
      const previous = app;
      const oldStorage = storage;
      app = next;
      storage = nextStorage;
      if (!!storage !== !!oldStorage || storage?.key !== oldStorage?.key) return start();

      // キーがない場合も、別の保存内容を古い画面の状態で上書きしない。
      let data;
      if (storage && storage !== oldStorage && storage.key == null) {
        data = read();
        if (data === unreadable || data !== source) return start(data);
      }
      let changes = app.restore(previous.save());
      // 状態の型が変わっても、端末に書けなかった確定済みの内容が読めれば引き継ぐ。
      if (!changes.length && pending) changes = app.load(pending);
      if (!changes.length) return start(data);
      render(changes);
      // 新しい保存形式を比較の基準にし、書き込みに失敗した変更だけは再試行する。
      if (!writeFailed) sync(true);
    },
    dispatch(id, phase, value, y) {
      const persist = writable && updates.has(phase);
      // 起動時に比較用のJSONを作れなかったら、次の更新の前に取り直す。
      if (persist && last === undefined) sync();
      const changes = phase === CHANGE ? app.change(id, value) : app.event(id, phase, value, y);
      // 保存処理でもRustのメモリが移動するので、先に画面の変更を読み切る。
      const viewOnly = changes[0] === SKIP_STORE;
      if (!viewOnly || changes.length > 1) render(changes);
      if (viewOnly) {
        if (writeFailed && last !== undefined) sync();
      } else if (persist) {
        // 更新前に比較用のJSONを作れなかった場合は端末から読んだ内容と比較する。
        if (last === undefined) last = source;
        sync();
      }
    },
  };
};
