const {Alert} = require('react-native');
const storage = require('expo-sqlite/kv-store').default;
const {register, showStorageError} = require('oxide-native');

const key = '__APP_KEY__.note.v1';
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  saveOnEdit: true,
  read: () => storage.getItemSync(key),
  write: json => storage.setItemSync(key, json),
  onError(action) {
    if (action === 'read') {
      showStorageError('Could not open your note', 'Saving is paused to protect your original note. Unsaved changes will be lost if you close the app.');
    } else {
      showStorageError('Could not save your note', 'Check your free space, then return to the app to retry.');
    }
  },
}, {
  onCommand(command, send) {
    if (command === 'confirm-clear') {
      Alert.alert('Clear this note?', 'This removes the saved title and text from this device.', [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Clear', style: 'destructive', onPress: () => send('clear')},
      ]);
    }
  },
});
if (__DEV__ && module.hot) module.hot.accept();
