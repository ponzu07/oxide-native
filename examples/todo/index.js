const {Alert, AppState} = require('react-native');
const storage = require('expo-sqlite/kv-store').default;
const {register} = require('oxide-native');

let pending;
function showError(title, message) {
  pending?.remove();
  pending = undefined;
  if (AppState.currentState === 'active') {
    Alert.alert(title, message);
    return;
  }
  pending = AppState.addEventListener('change', state => {
    if (state !== 'active') return;
    pending.remove();
    pending = undefined;
    Alert.alert(title, message);
  });
}

const key = 'oxide-todo.tasks.v1';
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  read: () => storage.getItemSync(key),
  write: (json) => storage.setItemSync(key, json),
  onError(action) {
    if (action === 'read') {
      showError('タスクを読み込めません', '以前のデータを保護するため、保存を止めています。未保存の変更はアプリを終了すると失われます。');
    } else {
      showError('タスクを保存できません', '端末の空き容量を確認してください。');
    }
  },
});
if (__DEV__ && module.hot) module.hot.accept();
