// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Rustを編集すると起動処理も読み直されるので、表示中の画面はここに残す。
let running;

exports.register = function register(registry, engine, start) {
  function accept() {
    registry.registerRunnable('main', ({rootTag}) => {
      if (rootTag === running?.rootTag) return;
      const previous = running?.close();
      running = start(rootTag, previous);
    });
  }
  if (running) running.controller.replace(engine, accept);
  else accept();
};
