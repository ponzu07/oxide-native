// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const tag = 'catima-code';

function lighting(brightness, awake) {
  let requested = false;
  let timer;
  let restore;
  let pending = Promise.resolve();

  function apply(enabled) {
    // 素早い開閉でも、それぞれの復元が次の設定より先に終わるようにする。
    pending = pending.then(async () => {
      try {
        if (enabled) await awake.activateKeepAwakeAsync(tag);
        else await awake.deactivateKeepAwake(tag);
      } catch {
        // スリープの制御が利用できなくても輝度の設定と復元は行う。
      }
      try {
        if (enabled) {
          if (await brightness.isUsingSystemBrightnessAsync()) {
            restore = () => brightness.restoreSystemBrightnessAsync();
          } else {
            const saved = await brightness.getBrightnessAsync();
            restore = () => brightness.setBrightnessAsync(saved);
          }
          await brightness.setBrightnessAsync(1);
        } else {
          await restore?.();
          restore = undefined;
        }
      } catch {
        // 輝度調整を利用できない端末でもコードを提示できる。
      }
    });
    return pending;
  }

  return enabled => {
    if (requested === enabled) return pending;
    requested = enabled;
    if (enabled) {
      // 画面の回転や再描画で延長しない。再び開くときは新たに計る。
      timer = setTimeout(
        () => {
          timer = undefined;
          apply(false);
        },
        5 * 60 * 1000,
      );
    } else {
      if (timer === undefined) return pending;
      clearTimeout(timer);
      timer = undefined;
    }
    return apply(enabled);
  };
}

exports.lighting = lighting;
