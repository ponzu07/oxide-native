const {Alert} = require('react-native');
const storage = require('expo-sqlite/kv-store').default;
const {register} = require('oxide-native');

const key = 'oxide-todo.tasks.v1';
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  read: () => storage.getItemSync(key),
  write: (json) => storage.setItemSync(key, json),
  onError(action) {
    if (action === 'read') {
      Alert.alert('タスクを読み込めません', '以前のデータを保護するため、再起動するまで変更は保存されません。');
    } else {
      Alert.alert('タスクを保存できません', '端末の空き容量を確認してください。');
    }
  },
});
if (__DEV__ && module.hot) module.hot.accept();
