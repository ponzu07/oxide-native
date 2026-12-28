'use strict';

const {AppState, Dimensions, Platform, StatusBar} = require('react-native');
const Brightness = require('expo-brightness');
const KeepAwake = require('expo-keep-awake');
const {lighting} = require('./lighting');

let imageTag = 20000000;
const NIGHT = 0xff191315 | 0;

// 提示画面だけ、Rustが作る操作欄の上にネイティブの画像を置く。
function presentation(fabric) {
  const light = lighting(Brightness, KeepAwake);
  let image;
  let current;
  let scene;
  let rootTag;
  let roots;
  let dark;
  let darkBars;
  let wide;
  const inputs = new WeakSet();
  function fieldProps(props) {
    const field = {
      ...props,
      placeholderTextColor: dark ? 0xffc5aeb0 | 0 : 0xff695c5c | 0,
    };
    if (Platform.OS !== 'ios') return field;
    field.keyboardAppearance = dark ? 'dark' : 'light';

    // 空のUITextViewは読み上げ名の後に案内文も読み上げる。
    if (props.placeholder === '会員番号') field.placeholder = '例 0012-AB';
    else if (props.placeholder === '空欄ならカード番号と同じ') field.accessibilityLabel = 'バーコードの値';
    else return field;

    // 連続入力で桁が抜けるのを防ぐため、番号欄はUITextViewで受けて改行キーで確定する。
    return {
      ...field,
      multiline: true,
      submitBehavior: 'blurAndSubmit',
      keyboardType: 'numbers-and-punctuation',
      autoCorrect: false,
      spellCheck: false,
      smartInsertDelete: false,
    };
  }
  const manager = {
    createNode(tag, name, root, props, handle) {
      if (name === 'RCTSafeAreaView')
        return fabric.createNode(tag, name, root, {...props, backgroundColor: 0}, handle);
      if (name !== 'AndroidTextInput' && name !== 'RCTSinglelineTextInputView')
        return fabric.createNode(tag, name, root, props, handle);
      const field = fieldProps(props);
      const view = Platform.OS === 'ios' && field.multiline ? 'RCTMultilineTextInputView' : name;
      const node = fabric.createNode(tag, view, root, field, handle);
      inputs.add(node);
      return node;
    },
    cloneNodeWithNewProps(node, props) {
      if (!inputs.has(node)) return fabric.cloneNodeWithNewProps(node, props);
      const updated = fabric.cloneNodeWithNewProps(node, fieldProps(props));
      inputs.add(updated);
      return updated;
    },
    cloneNodeWithNewChildren: (...args) => fabric.cloneNodeWithNewChildren(...args),
    appendChild: (...args) => fabric.appendChild(...args),
    registerEventHandler: (...args) => fabric.registerEventHandler(...args),
    dispatchCommand: (...args) => fabric.dispatchCommand(...args),
    completeRoot(tag, children) {
      rootTag = tag;
      roots = children;
      draw();
    },
  };
  function draw() {
    // Fabricで既存のツリーを別の親へ移すと、戻ったときに子が破棄される。
    // 親を固定し、提示中だけ同じ階層に画像を追加する。
    const {width, height} = Dimensions.get('window');
    const landscape = !!image && width > height && width >= 480;
    const flexDirection = landscape ? 'row' : 'column';
    const bars = dark && (!image || !!image.photo);
    const backgroundColor = bars ? NIGHT : -1;
    if (!scene) {
      scene = fabric.createNode(
        imageTag,
        'RCTView',
        rootTag,
        {flex: 1, flexDirection, backgroundColor, collapsable: false},
        {},
      );
      imageTag += 2;
    } else if (darkBars !== bars || wide !== landscape) {
      scene = fabric.cloneNodeWithNewProps(scene, {backgroundColor, flexDirection});
    }
    wide = landscape;
    if (darkBars !== bars) {
      darkBars = bars;
      StatusBar.setBarStyle(bars ? 'light-content' : 'dark-content');
    }
    if (!image) {
      current = undefined;
      scene = fabric.cloneNodeWithNewChildren(scene, roots);
      fabric.completeRoot(rootTag, [scene]);
      return;
    }
    const size = image.photo
      ? Math.max(100, height - 248)
      : Math.max(100, Math.min(width - 32, height * 0.49));
    // 横画面では会員番号と閉じるボタンの領域をコードの隣に確保する。
    const geometry = landscape
      ? {
          width: Math.floor(width * 0.56),
          height: Math.max(80, height - 76),
          marginLeft: 54,
          marginRight: 0,
          marginTop: 30,
        }
      : {width: null, height: size, marginLeft: 12, marginRight: 12, marginTop: 54};
    if (!current) {
      current = fabric.createNode(
        imageTag,
        'RCTImageView',
        rootTag,
        {
          source: [{uri: image.uri, width: image.width, height: image.height}],
          accessible: true,
          accessibilityLabel: image.photo
            ? 'カードの写真'
            : image.share
              ? 'カードを渡すためのコード'
              : '提示用バーコード',
          resizeMode: 'contain',
          ...geometry,
          fadeDuration: 0,
        },
        {},
      );
      imageTag += 2;
    } else {
      current = fabric.cloneNodeWithNewProps(current, geometry);
    }
    scene = fabric.cloneNodeWithNewChildren(scene, [current, ...roots]);
    fabric.completeRoot(rootTag, [scene]);
  }
  const rotation = Dimensions.addEventListener('change', () => {
    if (image && roots) draw();
  });
  const status = AppState.addEventListener('change', mode =>
    light(!!image && !image.photo && mode === 'active'),
  );
  return {
    manager,
    select(next, isDark) {
      dark = isDark;
      if (next !== image) current = undefined;
      image = next;
      light(!!image && !image.photo && AppState.currentState === 'active');
    },
    close() {
      rotation.remove();
      status.remove();
      light(false);
    },
  };
}
exports.presentation = presentation;
