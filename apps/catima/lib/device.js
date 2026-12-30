// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const {Alert, PermissionsAndroid, Platform, Share} = require('react-native');
const {requireOptionalNativeModule} = require('expo');
const Clipboard = require('expo-clipboard');
const {getDocumentAsync} = require('expo-document-picker');
const {Directory, File, Paths} = require('expo-file-system');
const Sharing = require('expo-sharing');
const {BackupError} = require('./archive');
const {setNativeChecks} = require('./binary');
const {photoKey} = require('./photos');
const {sharedCards, shareUrl} = require('./transfer');
const {incoming, checkAndroidDocument} = require('./incoming');
const {readBackup, importBackup, exportBackup, saveBackups} = require('./backup');

const fileScanner = requireOptionalNativeModule('CatimaScanner');
const androidScanner = Platform.OS === 'android' ? fileScanner : null;
const protection = Platform.OS === 'android' ? requireOptionalNativeModule('CatimaBackup') : null;
setNativeChecks(protection);
exports.capabilities = {zip_password: !!protection, pdf: !!fileScanner?.scanPdfAsync};
const cancel = {type: 'Cancel'};
const notice = text => ({type: 'Notice', text});
const {DeviceError, scanned, barcodeTypes, fromFile} = require('./scan');

let cancelScan;
exports.cancelScan = () => cancelScan?.();

// 共有内容を自動解決するとURLを取得する場合があるため、生のデータだけを使う。
exports.takeShare = function () {
  if (!androidScanner) return;
  try {
    const payloads = Sharing.getSharedPayloads();
    if (payloads.length) Sharing.clearSharedPayloads();
    return incoming(payloads);
  } catch (error) {
    return notice(error instanceof DeviceError ? error.message : '共有された内容を確認してください。');
  }
};

exports.listenForDocuments = function (linking, offer) {
  if (Platform.OS !== 'ios' || !fileScanner?.takeDocumentAsync) return;
  const pending = new Set();
  let active = true;
  const failed = () => {
    if (active) offer(notice('書類を開けませんでした。ファイルを選び直してください。'));
  };
  async function receive(url) {
    if (!active || typeof url !== 'string' || !url.startsWith('file:///') || pending.has(url)) return;
    pending.add(url);
    let copy;
    try {
      copy = await fileScanner.takeDocumentAsync(url);
      if (active && copy) await offer({type: 'File', kind: copy.kind, uri: copy.uri});
    } catch {
      failed();
    } finally {
      pending.delete(url);
      // 画面を閉じて読み込みが始まらなかった場合も、受け取ったコピーだけを削除する。
      if (copy) removeCopy(new File(copy.uri));
    }
  }
  const subscription = linking.addEventListener('url', event => receive(event.url));
  linking.getInitialURL().then(receive, failed);
  return {remove() {
    active = false;
    subscription.remove();
  }};
};

async function scan() {
  if (androidScanner) {
    const grant = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (grant !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new DeviceError('設定でカメラの使用を許可してください。');
    }
    const barcode = await androidScanner.scanAsync();
    return barcode ? scanned(barcode) : cancel;
  }

  const {Camera, CameraView} = require('expo-camera');
  if (!CameraView.isModernBarcodeScannerAvailable) {
    throw new DeviceError('この端末ではスキャンできません。画像から読み取るか、番号を入力してください。');
  }
  // AndroidのExpo GoではGoogleのスキャナを使うため、アプリのカメラ権限は不要。
  const ios = Platform.OS === 'ios';
  if (ios && !(await Camera.requestCameraPermissionsAsync()).granted) {
    throw new DeviceError('設定でカメラの使用を許可してください。');
  }

  let finish;
  const result = new Promise(resolve => {
    finish = resolve;
  });
  const subscription = CameraView.onModernBarcodeScanned(finish);
  let timer;
  try {
    await CameraView.launchScanner({barcodeTypes});
    if (ios) {
      // iOSは表示時にPromiseが完了し、スワイプで閉じても通知されない。
      // 画面に戻った後の最初の操作かタイムアウトで待機を解除する。
      cancelScan = () => finish(null);
      timer = setTimeout(cancelScan, 120000);
    } else {
      // Androidではスキャン完了後にPromiseが解決する。イベントが届かなくても復帰する。
      timer = setTimeout(() => finish(null), 3000);
    }
    const barcode = await result;
    return barcode ? scanned(barcode) : cancel;
  } finally {
    clearTimeout(timer);
    cancelScan = undefined;
    subscription.remove();
    if (ios) await CameraView.dismissScanner();
  }
}

function removeCopy(file) {
  try {
    if (file.exists) file.delete();
  } catch {
    // OSがキャッシュを削除した場合は処理を続ける。
  }
}

async function scanFile(file) {
  const results = fileScanner
    ? await fileScanner.scanImageAsync(file.uri)
    : await require('expo-camera').Camera.scanFromURLAsync(file.uri, barcodeTypes);
  return fromFile(results, !fileScanner && Platform.OS === 'ios');
}

async function scanAttachment(state, readImage) {
  const key = state.draft.photos?.[state.side];
  if (!key) throw new DeviceError('読み取る写真を選んでください。');
  const file = new File(Paths.cache, 'DocumentPicker', 'card-' + Date.now() + '.png');
  file.create({intermediates: true});
  try {
    await file.write(readImage(key));
    return await scanFile(file);
  } finally {
    removeCopy(file);
  }
}

async function pick(kind, state, readImage, sharedUri) {
  const android = Platform.OS === 'android';
  const backup = kind === 'import';
  let asset = {uri: sharedUri};
  if (!sharedUri) {
    const result = await getDocumentAsync({
      type: kind === 'pdf' ? 'application/pdf' : kind === 'image' ? 'image/*' : '*/*',
      // AndroidのExpo Goでは選択画面によるコピーがアプリの読める領域に入らない。
      copyToCacheDirectory: !android,
      multiple: false,
    });
    if (result.canceled) return cancel;
    asset = result.assets[0];
  }
  if (android) checkAndroidDocument(asset, kind);
  else if (!asset.uri.startsWith('file:///')) throw new DeviceError('端末のファイルを選んでください。');
  // APKでは共有と同じく実際に読んだ量に上限を設けて一時コピーを作る。
  const uri = androidScanner ? await androidScanner.copySharedAsync(asset.uri, backup) : asset.uri;
  const file = new File(uri);
  try {
    if (backup) {
      const reader = android ? protection : fileScanner;
      return await importBackup(await readBackup(file), reader, state.wallet, readImage, file.uri);
    }
    if (file.size > 32 * 1024 * 1024) throw new DeviceError('32MB以下のファイルを選んでください。');
    if (kind === 'pdf') return fromFile(await fileScanner.scanPdfAsync(file.uri));
    return await scanFile(file);
  } finally {
    if ((android || !sharedUri) && file.uri.startsWith(Paths.join(Paths.cache, 'DocumentPicker') + '/')) {
      removeCopy(file);
    }
  }
}

async function photo(camera, side) {
  const Picker = require('expo-image-picker');
  const {ImageManipulator, SaveFormat} = require('expo-image-manipulator');
  if (camera && !(await Picker.requestCameraPermissionsAsync()).granted) {
    throw new DeviceError('設定でカメラの使用を許可してください。');
  }
  const launch = camera ? Picker.launchCameraAsync : Picker.launchImageLibraryAsync;
  const result = await launch({mediaTypes: ['images'], quality: 1, exif: false});
  if (result.canceled) return cancel;
  const {uri} = result.assets[0];
  const size = side === 'icon' ? 256 : 1440;
  let context;
  let image;
  let file;
  try {
    context = ImageManipulator.manipulate(uri, {maxWidth: size, maxHeight: size});
    image = await context.renderAsync();
    const output = await image.saveAsync({format: SaveFormat.PNG});
    file = new File(output.uri);
    const bytes = await file.bytes();
    const key = photoKey(bytes);
    return {type: 'Photo', key, images: new Map([[key, bytes]])};
  } finally {
    image?.release();
    context?.release();
    if (file) removeCopy(file);
    if (uri.startsWith(Paths.join(Paths.cache, 'ImagePicker') + '/')) removeCopy(new File(uri));
  }
}

function confirmSplit(total, protectedZip) {
  return new Promise(resolve => {
    Alert.alert(
      'ZIPを' + total + '個に分けて保存',
      'データが多いため、同じフォルダーに分けて保存します。復元時はすべて取り込んでください。' +
        (protectedZip ? 'パスワードはZIPごとに設定します。' : 'ZIPは暗号化されません。'),
      [
        {text: 'キャンセル', style: 'cancel', onPress: () => resolve(false)},
        {text: '分けて保存', onPress: () => resolve(true)},
      ],
      {cancelable: true, onDismiss: () => resolve(false)},
    );
  });
}

async function backup(state, readImage) {
  if (!(await Sharing.isAvailableAsync())) throw new DeviceError('この端末ではファイルを共有できません。');
  const data = await exportBackup(state, readImage, protection);
  if (!data) return cancel;
  const file = new File(Paths.cache, `catima-${Date.now()}.zip`);
  file.create();
  try {
    await file.write(data);
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/zip',
      UTI: 'public.zip-archive',
      dialogTitle: 'バックアップを保存・共有',
    });
    // 共有先が選択画面を閉じた直後にファイルを開く場合がある。
    setTimeout(() => removeCopy(file), 60000);
  } catch (error) {
    removeCopy(file);
    throw error;
  }
  // 共有シートの応答から保存完了とキャンセルは区別できない。
  return cancel;
}

const errors = {
  import: '読み込めませんでした。バックアップの形式と内容を確認してください。',
  saveBackup: '保存できませんでした。書き込み可能なフォルダーを選んでください。',
  export: 'バックアップを書き出せませんでした。',
  image: '画像を読み取れませんでした。',
  scanPhoto: 'カードの写真を読み取れませんでした。',
  pdf: 'PDFを読み取れませんでした。パスワードのない20ページ以内のPDFを選んでください。',
  photoFile: '写真を開けませんでした。別の画像を選んでください。',
  photoCamera: '写真を撮影できませんでした。カメラの設定を確認してください。',
  scan: 'スキャンを開始できませんでした。画像から読み取るか、番号を入力してください。',
  share: '共有リンクを作成できませんでした。',
  paste: 'Catimaの共有リンクをコピーしてから貼り付けてください。',
  copy: '会員番号をコピーできませんでした。',
};

exports.perform = async function (effect, state, readImage, sharedUri, imageSizes) {
  try {
    switch (effect) {
      case 'import':
      case 'image':
      case 'pdf':
        return await pick(effect, state, readImage, sharedUri);
      case 'saveBackup':
        return await saveBackups(state, readImage, protection, {
          imageSizes,
          confirm: confirmSplit,
          directory: () => Directory.pickDirectoryAsync(),
        });
      case 'photoFile':
      case 'photoCamera':
        return await photo(effect === 'photoCamera', state.side);
      case 'scanPhoto':
        return await scanAttachment(state, readImage);
      case 'scan':
        return await scan();
      case 'export':
        return await backup(state, readImage);
      case 'paste':
        return sharedCards(await Clipboard.getStringAsync());
      case 'copy':
      case 'share': {
        const card = state.wallet.cards.find(c => c.id === state.current);
        if (!card) throw new DeviceError('カードが見つかりません。');
        if (effect === 'copy') {
          const copied = await Clipboard.setStringAsync(card.cardid, {
            ios: {localOnly: true},
            android: {isSensitive: true},
          });
          if (!copied) throw new DeviceError(errors.copy);
          return notice('会員番号をコピーしました。');
        }
        const result = await Share.share({message: shareUrl(card, state)});
        return result.action === Share.dismissedAction ? cancel : notice('共有リンクを作成しました。');
      }
      default:
        throw new DeviceError('未対応の操作です。');
    }
  } catch (error) {
    if (error instanceof DeviceError || error instanceof BackupError) throw error;
    if (
      effect === 'saveBackup' &&
      ['ERR_PICKER_CANCELLED', 'ERR_FILE_PICKING_CANCELLED'].includes(error?.code)
    )
      return cancel;
    if (effect === 'scan' && error?.code === 'ERR_BARCODE_SCANNING_CANCELLED') return cancel;
    // ネイティブの例外や解析エラーにはファイル名やカード情報が含まれる場合がある。
    throw new Error(errors[effect]);
  }
};
