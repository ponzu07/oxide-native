const {AppState} = require('react-native');
const storage = require('expo-sqlite/kv-store').default;
const {register} = require('oxide-native');

const key = 'oxide-native.note.preview.v1';
let paused = false;
const attempts = [];
let report;
register(__DEV__ ? require('./generated/app.mjs') : null, {
  key,
  read: () => storage.getItemSync(key),
  write(json) {
    attempts.push(AppState.currentState);
    if (AppState.currentState === 'background') paused = true;
    if (!paused || AppState.currentState !== 'active') throw new Error('Storage unavailable');
    storage.setItemSync(key, json);
    if (storage.getItemSync(key) === json) report(attempts.join(' > '));
  },
  onError(action) {
    if (action === 'write') report('Saving paused');
    else throw new Error('Read failed');
  },
}, {
  subscribe(send) { report = send; },
});
if (__DEV__ && module.hot) module.hot.accept();
