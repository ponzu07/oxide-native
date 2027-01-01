const storage = require('expo-sqlite/kv-store').default;
const {register, showStorageError} = require('oxide-native');

const key = 'oxide-todo.tasks.v1';
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  read: () => storage.getItemSync(key),
  write: (json) => storage.setItemSync(key, json),
  onError(action) {
    if (action === 'read') {
      showStorageError('タスクを読み込めません', '以前のデータを保護するため、保存を止めています。未保存の変更はアプリを終了すると失われます。');
    } else {
      showStorageError('タスクを保存できません', '端末の空き容量を確認してください。アプリに戻ると保存を再試行します。');
    }
  },
}, {images: {empty: require('./assets/empty.png')}});
if (__DEV__ && module.hot) module.hot.accept();
