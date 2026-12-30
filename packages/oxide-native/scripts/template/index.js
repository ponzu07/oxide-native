const {register} = require('oxide-native');

register(__DEV__ ? require('./generated/app.mjs') : null);
if (__DEV__ && module.hot) module.hot.accept();
