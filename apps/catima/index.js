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
const {register} = require('./lib/register');
const {presentation} = require('./lib/presentation');
const {barcodePng} = require('./lib/barcode');
const {perform, cancelScan, capabilities, takeShare, listenForDocuments} = require('./lib/device');

const engine = __DEV__
  ? require('oxide-native/src/converted').converted(require('./generated/app.mjs'))
  : require('oxide-native/android/specs/NativeOxide').default;

function start(rootTag, previous) {
  const display = presentation(globalThis.nativeFabricUIManager);
  const ios = Platform.OS === 'ios';
  const opening = Keyboard.metrics?.();
  let keyboardHeight = opening?.height ?? 0;
  const renderer = createRenderer(
    (...args) => {
      if (args[1] === 0) cancelScan();
      controller.dispatch(...args);
    },
    display.manager,
    Platform.OS,
    name => controller.preview(name),
  );
  const controller = createController(engine, {
    storage: createStorage(openDatabaseSync, legacy),
    capabilities,
    refresh: renderer.refresh,
    reloadError: message => console.warn(message),
    displaySettings() {
      const {width, height, fontScale = 1} = Dimensions.get('window');
      const wide = width >= 500 && width > height;
      const large_text = !wide && width < 230 * fontScale;
      const search_only = keyboardHeight > 0 && (large_text || (wide && height - keyboardHeight < 240 * fontScale));
      return {dark: Appearance.getColorScheme() === 'dark', wide, large_text, search_only};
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
    if (keyboardHeight > 0 && opening.screenY > 0) renderer.fitKeyboard(rootTag, opening.screenY);
    subscriptions.push(Keyboard.addListener('keyboardDidChangeFrame', ({endCoordinates}) => {
      const {height, screenY} = endCoordinates;
      if (keyboardHeight && Number.isFinite(height) && height > 0 &&
          screenY > 0 && screenY < Dimensions.get('window').height) adjustKeyboard(endCoordinates);
    }));
    const documents = listenForDocuments(Linking, controller.offer);
    if (documents) subscriptions.push(documents);
  } else if (Platform.OS === 'android') {
    subscriptions.push(Linking.addEventListener('url', checkShare));
    checkShare();
  }
  function adjustKeyboard(coords) {
    keyboardHeight = coords?.height ?? 0;
    if (ios || !__DEV__) {
      const bottom = !coords ? 0 : ios ? coords.screenY : Dimensions.get('screen').height - keyboardHeight;
      renderer.fitKeyboard(rootTag, bottom > 0 ? bottom : null);
    }
    controller.refresh();
  }
  subscriptions.push(
    Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => adjustKeyboard(event.endCoordinates)),
    Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => adjustKeyboard(null)),
  );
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


// このシミュレーター用の2枚のカードを初期データとして使う。
legacy?.setItemSync('catima-oxide.wallet.v1', JSON.stringify({
  "cards": [
    {
      "id": 1,
      "note": "",
      "barcodeid": "",
      "barcodetype": "",
      "barcodeencoding": "UTF-8",
      "balance": "0",
      "balancetype": "",
      "validfrom": "",
      "expiry": "",
      "headercolor": -16749978,
      "starstatus": false,
      "archive": false,
      "lastused": 0,
      "groups": [],
      "store": "図書館",
      "cardid": "001421356"
    },
    {
      "id": 2,
      "note": "",
      "barcodeid": "",
      "barcodetype": "QR_CODE",
      "barcodeencoding": "UTF-8",
      "balance": "0",
      "balancetype": "",
      "validfrom": "",
      "expiry": "",
      "headercolor": -12434878,
      "starstatus": false,
      "archive": false,
      "lastused": 0,
      "groups": [],
      "store": "書店新宿支店",
      "cardid": "000314159"
    }
  ],
  "groups": []
}));
register(AppRegistry, engine, start);
if (__DEV__ && module.hot) module.hot.accept();
