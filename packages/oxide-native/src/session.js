'use strict';

const {UP, CHANGE, SUBMIT, END_REACHED, FOCUS, REMOUNT, BACK, HANDLED, SKIP_STORE, COMMAND, reader} = require('./protocol');
const updates = new Set([UP, CHANGE, SUBMIT, END_REACHED, BACK, FOCUS]);
const unreadable = Symbol();

function notifyWrite(storage, error) {
  storage.onError('write', error);
}

exports.createSession = function createSession(app, storage, render, onCommand, onWriteError = notifyWrite) {
  let source;
  let sourceKey;
  let last;
  let pending;
  let attempted;
  let writable = false;
  let retryAfter = null;
  let dismissWriteError;

  function read(notify = true) {
    if (!storage) return null;
    try {
      return storage.read() ?? null;
    } catch (error) {
      if (notify) storage.onError('read', error);
      return unreadable;
    }
  }

  function changedElsewhere(data) {
    return data !== unreadable && data !== source && data !== attempted;
  }

  function needsSnapshot() {
    return retryAfter === 'encode' && last !== undefined;
  }

  function recover(data, previous) {
    if (needsSnapshot()) {
      // 古い保存内容を使う前に、失敗した画面で最新のJSONを作り直す。
      let json;
      try {
        json = (previous ?? app).store();
      } catch {
        // 最初の変換失敗で通知済み。
      }
      if (json) pending = json;
      else if (previous) return [];
      else if (app.save && app.restore) {
        // 画面の再作成に未対応の開発版でも、同じ型の画面は復元できる。
        const current = app.restore(app.save());
        if (current.length) return current;
      }
    }
    // 画面の型が変わっても保存形式が同じなら、確定済みの内容を引き継ぐ。
    const saved = pending ?? (writable && data === unreadable ? last ?? source : undefined);
    if (saved) return app.load(saved);
    // 空だった保存先を一時的に読めなくても、復旧後は初回の編集を保存できるようにする。
    if (writable && data === unreadable && source === null && last === undefined) return app.start();
    return [];
  }

  function start(data = read()) {
    source = data;
    sourceKey = storage?.key;
    pending = attempted = undefined;
    writable = !!storage && data !== unreadable;
    retryAfter = null;
    dismissWriteError = undefined;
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
    if (!writable || storage.key !== sourceKey) return;
    if (resetBaseline) last = undefined;
    let json;
    try {
      json = app.store();
      if (!json) throw new Error('The Rust app did not produce JSON for storage.');
      if (resetBaseline) {
        last = json;
        return;
      }
      if (retryAfter) {
        // 再読み込みには最新の確定内容を使い、端末との照合には実際に書き込もうとした内容を使う。
        const changed = last !== undefined && json !== last;
        pending = changed || attempted !== undefined ? json : undefined;
        // 例外の直前に書き込めていたら、その内容を基準にする。別の更新は上書きしない。
        const stored = read(false);
        if (stored === unreadable) return;
        if (stored === attempted || stored === json) last = source = stored;
        else if (stored !== source) return;
      }
      if (last !== undefined && json !== last) {
        pending = attempted = json;
        storage.write(json);
        source = json;
      }
      pending = attempted = undefined;
      last = json;
      retryAfter = null;
      dismissWriteError?.();
      dismissWriteError = undefined;
    } catch (error) {
      if (retryAfter !== 'write' && retryAfter !== 'encode') {
        dismissWriteError = onWriteError(storage, error);
      }
      retryAfter = json ? 'write' : 'encode';
    }
  }

  function resumeAfterEdit(previous, oldStorage, snapshot) {
    if (!!storage !== !!oldStorage || storage?.key !== sourceKey) return start();

    // 開発中に同じ保存先を別の処理が更新したら、その内容から再開する。
    const data = read();
    if (storage && storage !== oldStorage && storage.key == null) {
      if (data === unreadable || data !== source) return start(data);
    } else if (changedElsewhere(data)) {
      return start(data);
    }
    let changes = app.restore(snapshot ?? previous.save());
    if (!changes.length) changes = recover(data, previous);
    if (!changes.length) {
      if (!pending && !needsSnapshot()) return start(data);
      // 新しいコードで読めない未保存の変更がある間は、元の画面で編集と保存を続ける。
      return false;
    }
    render(changes);
    // 新しい保存形式を比較の基準にし、保存を保留した変更だけは再試行する。
    if (!retryAfter || (retryAfter === 'read' && !pending)) sync(true);
    // 一時的に読めなかったときも、次の保存の前に以前の内容と照合する。
    if (writable && data === unreadable) retryAfter ??= 'read';
  }

  return {
    start() {
      const sameKey = storage?.key === sourceKey;
      const data = read();
      const retry = sameKey && retryAfter && last !== undefined && !changedElsewhere(data);
      // 同じキーで一時的に読めない間は、前の画面を残して書き込みを待つ。
      const resume = writable && sourceKey != null && sameKey && (data === source || data === unreadable);
      if (retry || resume) {
        let changes = app.event(0, REMOUNT, 0, 0);
        if (!changes.length) changes = recover(data);
        if (changes.length) {
          render(changes, true);
          if (data === unreadable) retryAfter ??= 'read';
          else if (retryAfter) sync();
          return;
        }
      }
      start(data);
    },
    retry() {
      if (retryAfter) sync();
    },
    replace(next, nextStorage = storage) {
      // 復元中の例外でも、失敗した書き込みを元の保存先に再試行できるようにする。
      // JavaScriptだけを変更すると同じRustの状態を使う。別の保存先を開く前に下書きも含めて退避する。
      const snapshot = next.memory && next.memory === app.memory ? app.save() : undefined;
      if (snapshot && !snapshot.length) return false;
      const before = {app, storage, source, sourceKey, last, pending, attempted, writable, retryAfter, dismissWriteError};
      app = next;
      storage = nextStorage;
      let ready = false;
      try {
        ready = resumeAfterEdit(before.app, before.storage, snapshot) !== false;
        if (!ready) return false;
      } finally {
        if (!ready) {
          ({app, storage, source, sourceKey, last, pending, attempted, writable, retryAfter, dismissWriteError} = before);
          if (snapshot) app.restore(snapshot);
        }
      }
    },
    dispatch(id, phase, value, y) {
      const persist = writable && updates.has(phase);
      // 起動時に比較用のJSONを作れなかったら、次の更新の前に取り直す。
      if (persist && last === undefined) sync();
      let changes = phase === CHANGE ? app.change(id, value) : app.event(id, phase, value, y);
      // 旧版のRustや戻る処理の指定がない画面ではOSに任せる。
      if (phase === BACK && !changes.length) return false;
      const external = phase === CHANGE && id === 0;
      if ((external || phase === FOCUS) && !changes.length) return;
      // 保存処理でもRustのメモリが移動するので、先に画面の変更を読み切る。
      let command;
      if (changes[0] === COMMAND) {
        const input = reader(changes, 1);
        command = input.string();
        changes = input.remaining();
      }
      const viewOnly = changes[0] === SKIP_STORE;
      if (changes.length && changes[0] !== HANDLED && (!viewOnly || changes.length > 1)) render(changes);
      // 自動保存するメモでは、画面を作り直さない文字入力でも保存対象を比較する。
      if (persist && (!viewOnly || (phase === CHANGE && !external && storage.saveOnEdit))) {
        // 更新前に比較用のJSONを作れなかった場合は端末から読んだ内容と比較する。
        if (last === undefined) last = source;
        sync();
      } else if (viewOnly && retryAfter && last !== undefined) {
        sync();
      }
      if (command !== undefined) onCommand?.(command);
      if (phase === BACK) return true;
    },
  };
};
