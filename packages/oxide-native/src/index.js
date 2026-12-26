'use strict';

const {AppRegistry, Dimensions, Keyboard} = require('react-native');
const {createRenderer} = require('./fabric');
const {createSession} = require('./session');

let root;
let session;
let subscriptions = [];

exports.register = function register(wasm, storage) {
  const app = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!app) throw new Error('Rebuild the Android app with the oxide-native plugin.');

  // Metroは保存時にアプリの入り口を再実行する。
  if (__DEV__ && session) {
    session.replace(app);
    return;
  }

  AppRegistry.registerRunnable('main', ({rootTag}) => {
    if (session && root === rootTag) return;
    root = rootTag;
    const renderer = createRenderer((...args) => session.dispatch(...args));
    session = createSession(app, storage, (changes) => renderer.render(rootTag, changes));
    session.start();
    // Expo Goはキーボードの高さを余白に含める。独立したAPKでだけ高さを調整する。
    if (__DEV__) return;
    for (const sub of subscriptions) sub.remove();
    subscriptions = [
      Keyboard.addListener('keyboardDidShow', ({endCoordinates}) => {
        renderer.fitKeyboard(rootTag, Dimensions.get('screen').height - endCoordinates.height);
      }),
      Keyboard.addListener('keyboardDidHide', () => renderer.fitKeyboard(rootTag, null)),
    ];
  });
};
