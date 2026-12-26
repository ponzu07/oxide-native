'use strict';

const {AppRegistry} = require('react-native');
const {createRenderer} = require('./fabric');

let app;
let root;
let renderer;

exports.register = function register(wasm) {
  const next = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!next) throw new Error('Rebuild the Android app with the oxide-native plugin.');

  // Metroは保存時にアプリの入り口を再実行する。このモジュールに前の状態を残す。
  if (__DEV__ && renderer) {
    const changes = next.restore(app.save());
    app = next;
    renderer.render(root, changes);
    return;
  }

  app = next;
  AppRegistry.registerRunnable('main', ({rootTag}) => {
    if (renderer && root === rootTag) return;
    root = rootTag;
    renderer = createRenderer((...event) => renderer.render(root, app.event(...event)));
    renderer.render(root, app.start());
  });
};
