const { AndroidConfig } = require('expo/config-plugins');

module.exports = AndroidConfig.BuildProperties.createBuildGradlePropsConfigPlugin(
  [{ propName: 'reactNativeArchitectures', propValueGetter: () => 'arm64-v8a,x86_64' }],
  'withOxideNative',
);
