'use strict';

// 読み込めなかったデータを初期状態で上書きしない。
exports.createSession = function createSession(app, storage, render) {
  let last;
  let writable = false;
  let writeFailed = false;

  function initialScreen() {
    if (storage) {
      try {
        const data = storage.read();
        if (data != null) {
          const initial = app.load(data);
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
    writable = !!storage;
    writeFailed = false;
    render(initialScreen());
    // 復元前のJSONと比べると、下書きの入力だけでも未知の項目や書式が消える。
    if (writable) last = app.store();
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
      if (!json) return;
      if (json === last) {
        writeFailed = false;
        return;
      }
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
