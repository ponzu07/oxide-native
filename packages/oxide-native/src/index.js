'use strict';

const {AppRegistry, Dimensions, Keyboard, Platform} = require('react-native');
const {createRenderer} = require('./fabric');
const {createSession} = require('./session');

let entry;
let active;

exports.register = function register(wasm, storage) {
  const app = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!app) throw new Error('Rebuild the native app with the oxide-native plugin.');

  // Metroで更新したコードを、次に画面を開くときにも使う。
  entry = {app, storage};
  if (__DEV__ && active) {
    active.session.replace(app);
    return;
  }
  AppRegistry.registerRunnable('main', mount);
};

function mount({rootTag}) {
  if (active?.rootTag === rootTag) return;
  for (const sub of active?.subscriptions ?? []) sub.remove();
  const renderer = createRenderer((...args) => {
    if (active.session === session) session.dispatch(...args);
  }, globalThis.nativeFabricUIManager, Platform.OS);
  const session = createSession(entry.app, entry.storage, changes => renderer.render(rootTag, changes));
  active = {rootTag, session, subscriptions: []};
  session.start();

  // Android版のExpo Goはキーボードの高さを余白に含める。
  const ios = Platform.OS === 'ios';
  if (__DEV__ && !ios) return;
  function fit(height) {
    if (active.session === session) renderer.fitKeyboard(rootTag, height > 0 ? height : null);
  }
  active.subscriptions = [
    Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({endCoordinates}) => {
      fit(ios ? endCoordinates.screenY : Dimensions.get('screen').height - endCoordinates.height);
    }),
    Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => fit(null)),
  ];
}
