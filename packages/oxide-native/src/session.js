'use strict';

// 読み込めなかったデータを初期状態で上書きしない。
exports.createSession = function createSession(app, storage, render) {
  let last;
  let writable = !!storage;
  let writeFailed = false;

  function initialScreen() {
    if (storage) {
      try {
        last = storage.read();
        if (last != null) {
          const initial = app.load(last);
          if (!initial.length) throw new Error('Invalid stored data');
          return initial;
        }
      } catch (error) {
        writable = false;
        storage.onError('read', error);
      }
    }
    return app.start();
  }

  function start() {
    render(initialScreen());
    if (writable && last == null) last = app.store();
  }

  return {
    start,
    replace(next) {
      const changes = next.restore(app.save());
      app = next;
      if (changes.length) render(changes);
      else start();
    },
    dispatch(id, phase, value, y) {
      const changes = phase === 4 ? app.change(id, value) : app.event(id, phase, value, y);
      // 保存処理でもRustのメモリが移動するので、先に画面の変更を読み切る。
      render(changes);
      if (!writable || (phase !== 2 && phase !== 4)) return;
      const json = app.store();
      if (!json || json === last) return;
      try {
        storage.write(json);
        last = json;
        writeFailed = false;
      } catch (error) {
        if (!writeFailed) storage.onError('write', error);
        writeFailed = true;
      }
    },
  };
};
