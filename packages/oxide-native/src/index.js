'use strict';

const {AppRegistry, AppState, BackHandler, Dimensions, Keyboard, Platform} = require('react-native');
const {createRenderer} = require('./fabric');
const {BACK} = require('./protocol');
const {createSession} = require('./session');

let entry;
let active;

exports.register = function register(wasm, storage) {
  const app = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!app) throw new Error('Rebuild the native app with the oxide-native plugin.');

  if (__DEV__ && active) {
    active.session.replace(app, storage ?? null);
    return;
  }
  // 同じアプリの画面を作り直しても、失敗した保存を再試行できるようにする。
  entry = {
    session: createSession(app, storage, (changes, reset) => active.renderer.render(active.rootTag, changes, reset)),
    hasStorage: !!storage,
  };
  AppRegistry.registerRunnable('main', mount);
};

function mount({rootTag}) {
  if (active?.rootTag === rootTag) return;
  for (const sub of active?.subscriptions ?? []) sub.remove();
  const {session} = entry;
  const renderer = createRenderer((...args) => {
    if (active.renderer === renderer) session.dispatch(...args);
  }, globalThis.nativeFabricUIManager, Platform.OS);
  active = {rootTag, session, renderer, subscriptions: []};
  session.start();

  if (Platform.OS === 'android') {
    active.subscriptions.push(BackHandler.addEventListener('hardwareBackPress', () =>
      active.renderer === renderer && session.dispatch(0, BACK, 0, 0)));
  }

  // 開発中は再読み込みで保存処理を後から追加できる。
  if (__DEV__ || entry.hasStorage) {
    active.subscriptions.push(AppState.addEventListener('change', state => {
      if (state === 'background' && active.renderer === renderer) session.retry();
    }));
  }

  // Android版のExpo Goはキーボードの高さを余白に含める。
  const ios = Platform.OS === 'ios';
  if (__DEV__ && !ios) return;
  function fit(height) {
    if (active.renderer === renderer) renderer.fitKeyboard(rootTag, height > 0 ? height : null);
  }
  active.subscriptions.push(
    Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({endCoordinates}) => {
      fit(ios ? endCoordinates.screenY : Dimensions.get('screen').height - endCoordinates.height);
    }),
    Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => fit(null)),
  );
}
