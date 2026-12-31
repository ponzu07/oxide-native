const {
  AndroidConfig, withAndroidManifest, withAndroidStyles, withAppBuildGradle, withXcodeProject,
} = require('expo/config-plugins');
const { configureProject } = require('./scripts/ios');
const { rustTargets } = require('./scripts/android');

const withArchitectures = AndroidConfig.BuildProperties.createBuildGradlePropsConfigPlugin(
  [{ propName: 'reactNativeArchitectures', propValueGetter: () => Object.keys(rustTargets).join(',') }],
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

function withDisplayChanges(config) {
  return withAndroidManifest(config, (mod) => {
    // 文字や表示の大きさを変えたとき、入力中の画面を維持したまま再配置する。
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults).$;
    const key = 'android:configChanges';
    const changes = new Set((activity[key] ?? '').split('|').filter(Boolean));
    changes.add('density');
    changes.add('fontScale');
    activity[key] = [...changes].join('|');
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

const withRustAndroid = (config) => withAppBuildGradle(config, (mod) => {
  if (!mod.modResults.contents.includes('def oxideNativeDir =')) {
    mod.modResults.contents += bundleInputs;
  }
  return mod;
});

module.exports = (config) => {
  config = withArchitectures(config);
  config = withSystemBars(config);
  config = withDisplayChanges(config);
  config = withRustAndroid(config);
  return withXcodeProject(config, (mod) => {
    configureProject(mod.modResults);
    return mod;
  });
};
