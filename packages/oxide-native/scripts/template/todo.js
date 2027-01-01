const storage = require('expo-sqlite/kv-store').default;
const {register, showStorageError} = require('oxide-native');

const key = '__APP_KEY__.tasks.v1';
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  read: () => storage.getItemSync(key),
  write: json => storage.setItemSync(key, json),
  onError(action) {
    if (action === 'read') {
      showStorageError('Could not open your tasks', 'Saving is paused to protect your saved tasks. Unsaved changes will be lost if you close the app.');
    } else {
      showStorageError('Could not save your tasks', 'Check your free space, then return to the app to retry.');
    }
  },
});
if (__DEV__ && module.hot) module.hot.accept();
