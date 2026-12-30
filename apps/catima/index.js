'use strict';

const {
  AppRegistry,
  Alert,
  Appearance,
  AppState,
  BackHandler,
  Dimensions,
  Keyboard,
  Linking,
  Platform,
} = require('react-native');
const {openDatabaseSync} = require('expo-sqlite');
const legacy = require('expo-sqlite/kv-store').default;
const {createStorage} = require('./lib/storage');
const {createRenderer} = require('oxide-native/src/fabric');
const {createController} = require('./lib/controller');
const {presentation} = require('./lib/presentation');
const {barcodePng} = require('./lib/barcode');
const {perform, cancelScan, capabilities, takeShare, listenForDocuments} = require('./lib/device');

const engine = __DEV__
  ? require('oxide-native/src/converted').converted(require('./generated/app.mjs'))
  : require('oxide-native/android/specs/NativeOxide').default;

function start(rootTag, previous) {
  const display = presentation(globalThis.nativeFabricUIManager);
  const ios = Platform.OS === 'ios';
  const renderer = createRenderer(
    (...args) => {
      if (args[1] === 0) cancelScan();
      controller.dispatch(...args);
    },
    display.manager,
    Platform.OS,
  );
  const controller = createController(engine, {
    storage: createStorage(openDatabaseSync, legacy),
    capabilities,
    displaySettings() {
      const {width, height} = Dimensions.get('window');
      return {dark: Appearance.getColorScheme() === 'dark', wide: width >= 500 && width > height};
    },
    // 大きなバックアップでも先に処理中の画面を表示する。
    defer: fn => requestAnimationFrame(() => setTimeout(fn, 0)),
    perform,
    barcodePng,
    dismiss: () => Keyboard.dismiss(),
    error: message => Alert.alert('Catima Oxide', message),
    render(frame, image, dark) {
      display.select(image, dark);
      renderer.render(rootTag, frame);
    },
  });
  controller.start(previous);
  const checkShare = () => controller.offer(takeShare());
  const subscriptions = [
    Appearance.addChangeListener(() => controller.refresh()),
    Dimensions.addEventListener('change', () => controller.refresh()),
    BackHandler.addEventListener('hardwareBackPress', () => controller.back()),
    AppState.addEventListener('change', mode => {
      if (mode === 'active') {
        controller.refresh();
        checkShare();
      }
    }),
  ];
  if (ios) {
    const documents = listenForDocuments(Linking, controller.offer);
    if (documents) subscriptions.push(documents);
  } else if (Platform.OS === 'android') {
    subscriptions.push(Linking.addEventListener('url', checkShare));
    checkShare();
  }
  if (ios || !__DEV__) {
    subscriptions.push(
      Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({endCoordinates: c}) => {
        const height = ios ? c.screenY : Dimensions.get('screen').height - c.height;
        renderer.fitKeyboard(rootTag, height > 0 ? height : null);
      }),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
        renderer.fitKeyboard(rootTag, null),
      ),
    );
  }
  return {
    rootTag,
    controller,
    close() {
      for (const sub of subscriptions) sub.remove();
      const previous = controller.close();
      display.close();
      cancelScan();
      return previous;
    },
  };
}

let running = module.hot?.data?.running;
if (__DEV__ && running) running.controller.replace(engine);
AppRegistry.registerRunnable('main', ({rootTag}) => {
  if (rootTag === running?.rootTag) return;
  const previous = running?.close();
  running = start(rootTag, previous);
});
if (__DEV__ && module.hot) {
  module.hot.dispose(data => {
    data.running = running;
  });
  module.hot.accept();
}
