'use strict';

const {AppRegistry, Dimensions, Keyboard, Platform} = require('react-native');
const {createRenderer} = require('./fabric');
const {createSession} = require('./session');

let root;
let session;
let subscriptions = [];

exports.register = function register(wasm, storage) {
  const app = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!app) throw new Error('Rebuild the native app with the oxide-native plugin.');

  // Metroは保存時にアプリの入り口を再実行する。
  if (__DEV__ && session) {
    session.replace(app);
    return;
  }

  AppRegistry.registerRunnable('main', ({rootTag}) => {
    if (session && root === rootTag) return;
    root = rootTag;
    const renderer = createRenderer(
      (...args) => session.dispatch(...args), globalThis.nativeFabricUIManager, Platform.OS,
    );
    session = createSession(app, storage, (changes) => renderer.render(rootTag, changes));
    session.start();
    // Android版のExpo Goはキーボードの高さを余白に含める。
    const ios = Platform.OS === 'ios';
    if (__DEV__ && !ios) return;
    for (const sub of subscriptions) sub.remove();
    subscriptions = [
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({endCoordinates}) => {
        const height = ios ? endCoordinates.screenY : Dimensions.get('screen').height - endCoordinates.height;
        renderer.fitKeyboard(rootTag, height > 0 ? height : null);
      }),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => renderer.fitKeyboard(rootTag, null)),
    ];
  });
};
