const { AndroidConfig, withAndroidStyles, withAppBuildGradle, withXcodeProject } = require('expo/config-plugins');
const { configureProject } = require('./scripts/ios');

const withArchitectures = AndroidConfig.BuildProperties.createBuildGradlePropsConfigPlugin(
  [{ propName: 'reactNativeArchitectures', propValueGetter: () => 'arm64-v8a,x86_64' }],
  'withOxideNative',
);

function withSystemBars(config) {
  return withAndroidStyles(config, (mod) => {
    // 画面の上下は白い余白なので、システムバーの文字とアイコンは暗くする。
    for (const name of ['android:windowLightStatusBar', 'android:windowLightNavigationBar']) {
      AndroidConfig.Styles.assignStylesValue(mod.modResults, {
        add: true, name, value: 'true', parent: AndroidConfig.Styles.getAppThemeGroup(),
      });
    }
    return mod;
  });
}

// React Nativeの標準設定ではアプリの外にある中継の変更が差分ビルドに反映されない。
const bundleInputs = `
def oxideNativeDir = new File(["node", "--print", "require.resolve('oxide-native/package.json')"].execute(null, rootDir).text.trim()).parentFile
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
    inputs.dir(new File(oxideNativeDir, "src"))
    inputs.dir(new File(oxideNativeDir, "android/specs"))
}
`;

const withRustAndroid = (config) => withAppBuildGradle(withSystemBars(withArchitectures(config)), (mod) => {
  if (!mod.modResults.contents.includes('def oxideNativeDir =')) {
    mod.modResults.contents += bundleInputs;
  }
  return mod;
});

module.exports = (config) => withXcodeProject(withRustAndroid(config), (mod) => {
  configureProject(mod.modResults);
  return mod;
});
