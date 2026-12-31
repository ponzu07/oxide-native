'use strict';

const {Alert, Appearance, AppRegistry, AppState, BackHandler, Dimensions, Keyboard, Platform, StatusBar} = require('react-native');
const {createRenderer} = require('./fabric');
const {APPEARANCE, BACK, CHANGE, COMMAND, KEYBOARD, WINDOW} = require('./protocol');
const {createSession} = require('./session');

// アプリの再読み込みをまたいで、未表示の警告を1件だけ残す。
let pendingAlert;
exports.showStorageError = function showStorageError(title, message) {
  pendingAlert?.remove();
  pendingAlert = undefined;
  if (AppState.currentState === 'active') {
    Alert.alert(title, message);
    return;
  }
  const show = () => {
    if (pendingAlert !== notice || AppState.currentState !== 'active') return;
    pendingAlert = undefined;
    notice.remove();
    Alert.alert(title, message);
  };
  const subscription = AppState.addEventListener('change', state => {
    if (state !== 'active') return;
    // 画面の再作成で通知の順番が変わっても、保存の再試行を先に終える。
    if (notice.waitForRetry) queueMicrotask(show);
    else show();
  });
  const notice = {remove: () => subscription.remove()};
  pendingAlert = notice;
};

function reportWriteError(storage, error) {
  const previous = pendingAlert;
  storage.onError('write', error);
  const notice = pendingAlert;
  if (!notice || notice === previous) return;
  notice.waitForRetry = true;
  return () => {
    if (pendingAlert !== notice) return;
    pendingAlert = undefined;
    notice.remove();
  };
}

let entry;
let active;

function sendWindow(send, window) {
  if (!window) return;
  const {width, height, fontScale = 1} = window;
  const scale = Math.round(fontScale * 1000);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
      !Number.isInteger(scale) || scale <= 0 || scale > 0xffffffff) return;
  send(scale, WINDOW, width, height);
}

// 保存内容や編集中の状態を読み戻す前に、最初の画面の配色と大きさを決める。
function configureScreen(app) {
  if (entry.onCommand) app.event(0, COMMAND, 1, 0);
  // 旧版のRustは未知の通知で押下中のボタンを解除する。対応する画面だけに変更を送る。
  const flags = Appearance || Dimensions
    ? app.event(0, APPEARANCE, Number(Appearance?.getColorScheme() === 'dark'), 1)
    : [];
  entry.themed = flags[0] === APPEARANCE;
  entry.responsive = entry.themed && flags[1] === WINDOW;
  entry.keyboard = entry.responsive && flags[2] === KEYBOARD;
  if (entry.responsive) sendWindow((...args) => app.event(...args), Dimensions?.get('window'));
  if (entry.keyboard) {
    const height = active.keyboardHeight;
    if (Number.isFinite(height) && height >= 0) app.event(0, KEYBOARD, height, 0);
  }
}

function render(changes, reset) {
  const style = active.renderer.render(active.rootTag, changes, reset, entry.themed);
  if (style && (entry.themed || active.barStyle) && style !== active.barStyle) {
    StatusBar.setBarStyle(style);
    active.barStyle = style;
  }
}

function connect(screen) {
  const {subscribe, onCommand} = entry;
  if (!subscribe && !onCommand) return;
  let cleanup;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    cleanup?.();
  };
  const send = value => {
    if (closed) return;
    if (typeof value !== 'string') throw new TypeError('Expected a string for the Rust screen.');
    // 接続中に届いた通知も、画面の切り替えが終わってから渡す。
    queueMicrotask(() => {
      if (!closed) screen.session.dispatch(0, CHANGE, value);
    });
  };
  const command = onCommand && (value => queueMicrotask(() => {
    if (!closed) onCommand(value, send);
  }));
  try {
    const sub = subscribe?.(send);
    if (typeof sub === 'function') cleanup = sub;
    else if (typeof sub?.remove === 'function') cleanup = () => sub.remove();
    else if (sub != null) throw new TypeError('Return a cleanup function or a subscription with remove().');
    return {close, command};
  } catch (error) {
    close();
    throw error;
  }
}

function disconnect(channel) {
  try {
    channel?.close();
  } catch (error) {
    if (!__DEV__) throw error;
    console.warn('oxide-native stopped receiving messages but the subscription cleanup failed.', error);
  }
}

exports.register = function register(wasm, storage, {images, subscribe, onCommand} = {}) {
  const app = __DEV__
    ? require('./converted').converted(wasm)
    : require('../android/specs/NativeOxide').default;
  if (!app) throw new Error('Rebuild the native app with the oxide-native plugin.');

  if (__DEV__ && active) {
    const previous = entry;
    entry = {...previous, app, images, subscribe, onCommand};
    // 新しい画面の復元と通知の接続が終わるまでは、元の通知先を解除しない。
    let ready;
    let channel;
    try {
      // JavaScriptだけを編集したときはRustの状態を共有する。保存先を読む前に接続を確かめる。
      channel = connect(active);
      configureScreen(app);
      ready = active.renderer.refresh(() => active.session.replace(app, storage ?? null)) !== false;
    } catch (error) {
      // 例外がMetroに届くと次の修正でアプリ全体が起動し直し、下書きが消える。
      console.warn('oxide-native kept the current screen. Fix the error and save your code again.', error);
      return;
    } finally {
      if (!ready) {
        entry = previous;
        disconnect(channel);
      }
    }
    if (!ready) {
      console.warn('oxide-native kept the current screen because the new code could not restore unsaved edits. Save your changes and reload again.');
      return;
    }
    const old = active.channel;
    active.channel = channel;
    disconnect(old);
    return;
  }
  // 同じアプリの画面を作り直しても、失敗した保存を再試行できるようにする。
  entry = {
    app,
    session: createSession(app, storage, render, value => active.channel?.command?.(value), reportWriteError),
    hasStorage: !!storage,
    images,
    subscribe,
    onCommand,
  };
  AppRegistry.registerRunnable('main', mount);
};

function mount({rootTag}) {
  if (active?.rootTag === rootTag) return;
  disconnect(active?.channel);
  for (const sub of active?.subscriptions ?? []) sub.remove();
  const {session} = entry;
  const renderer = createRenderer((...args) => {
    if (active.renderer === renderer) session.dispatch(...args);
  }, globalThis.nativeFabricUIManager, Platform.OS, name => {
    const {images} = entry;
    if (!images) return;
    const source = typeof images === 'function'
      ? images(name)
      : Object.hasOwn(images, name) ? images[name] : undefined;
    return typeof source === 'number' ? require('react-native').Image.resolveAssetSource(source) : source;
  });
  const opening = Keyboard?.metrics?.();
  active = {rootTag, session, renderer, subscriptions: [], keyboardHeight: opening?.height ?? 0};
  configureScreen(entry.app);
  session.start();
  const screen = active;
  const channel = connect(screen);
  if (active !== screen) return disconnect(channel);
  screen.channel = channel;

  if (Dimensions?.addEventListener) {
    active.subscriptions.push(Dimensions.addEventListener('change', ({window}) => {
      if (entry.responsive && active.renderer === renderer) sendWindow(session.dispatch, window);
    }));
  }

  if (Appearance) {
    active.subscriptions.push(Appearance.addChangeListener(({colorScheme}) => {
      if (entry.themed && active.renderer === renderer) {
        session.dispatch(0, APPEARANCE, Number(colorScheme === 'dark'), 0);
      }
    }));
  }

  if (Platform.OS === 'android') {
    active.subscriptions.push(BackHandler.addEventListener('hardwareBackPress', () =>
      active.renderer === renderer && session.dispatch(0, BACK, 0, 0)));
  }

  // 開発中は再読み込みで保存処理を後から追加できる。
  if (__DEV__ || entry.hasStorage) {
    active.subscriptions.push(AppState.addEventListener('change', state => {
      if (active.renderer === renderer && (state === 'background' || state === 'active')) session.retry();
    }));
  }

  if (!Keyboard?.addListener) return;
  const ios = Platform.OS === 'ios';
  function fit(coords) {
    if (active.renderer !== renderer) return;
    const height = coords ? coords.height : 0;
    if (Number.isFinite(height) && height >= 0 && height !== active.keyboardHeight) {
      active.keyboardHeight = height;
      if (entry.keyboard) session.dispatch(0, KEYBOARD, height, 0);
    }
    // Android版のExpo Goはキーボードの高さを余白に含める。
    if (__DEV__ && !ios) return;
    const bottom = !coords ? null : ios ? coords.screenY : Dimensions.get('screen').height - height;
    renderer.fitKeyboard(rootTag, bottom > 0 ? bottom : null);
  }
  active.subscriptions.push(
    Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({endCoordinates}) => fit(endCoordinates)),
    Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => fit(null)),
  );
  if (ios) {
    if (opening?.height > 0) fit(opening);
    // 変換候補の表示などで高さだけが変わる。閉じた後に届いた位置の通知は扱わない。
    active.subscriptions.push(Keyboard.addListener('keyboardDidChangeFrame', ({endCoordinates}) => {
      if (active.renderer !== renderer || !active.keyboardHeight) return;
      const {height, screenY} = endCoordinates;
      if (Number.isFinite(height) && height > 0 && screenY > 0 &&
          screenY < (Dimensions?.get('window')?.height ?? Infinity)) fit(endCoordinates);
    }));
  }
}
