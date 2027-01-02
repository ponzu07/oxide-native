const {readFile, writeFile} = require('node:fs/promises');
const {
  IOSConfig, withDangerousMod,
  AndroidConfig, withAndroidManifest, withAndroidStyles, withAppBuildGradle,
  withSettingsGradle, withStringsXml, withXcodeProject,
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

function quoteProjectName(project, name) {
  const token = JSON.stringify(name);
  const keys = /^([ \t]*(?:name|productName|PRODUCT_NAME)[ \t]*=[ \t]*)([\d.e+]+)(?=[ \t]*;)/gm;
  const quote = (text, value) => text.replace(keys, (line, key, found) =>
    found === value ? key + token : line);
  const quoted = quote(project, name);

  // 古い生成物では001が1になる。元の名前が残るアプリとそのグループだけを直す。
  const previous = String(Number(name));
  if (previous === name) return quoted;
  const blocks = /^([ \t]*)[A-F0-9]{24} \/\* (\d+) \*\/ = \{\r?\n[ \t]+isa = (PBXNativeTarget|PBXGroup);[^{}]*^\1\};/gm;
  return quoted.replace(blocks, (block, indent, label, kind) => {
    if (label !== name) return block;
    const file = kind === 'PBXNativeTarget' ? name + '.app' : name + '-Bridging-Header.h';
    return block.includes('/* ' + file + ' */') ? quote(block, previous) : block;
  });
}

// Expoがアイコンの設定先を探す前に、数字だけの名前を文字列として残す。
function withIosProjectName(config) {
  return withDangerousMod(config, ['ios', async (mod) => {
    const {projectRoot, projectName} = mod.modRequest;
    if (!/^\d+$/.test(projectName)) return mod;
    const file = IOSConfig.Paths.getPBXProjectPath(projectRoot);
    const project = await readFile(file, 'utf8');
    const quoted = quoteProjectName(project, projectName);
    if (quoted !== project) await writeFile(file, quoted);
    return mod;
  }]);
}

function withAppName(config) {
  config = withSettingsGradle(config, (mod) => {
    const gradle = mod.modResults;
    if (gradle.language !== 'groovy' || !mod.name || !/^[a-z0-9-]+$/.test(mod.slug ?? '')) return mod;
    const name = AndroidConfig.Name.sanitizeNameForGradle(mod.name);
    // 表示名をGradleに使えない場合や、置換時に$が展開される場合はディレクトリ由来の名前を使う。
    if (name.trim() && !/^\.|\.$|\$/.test(name)) return mod;
    const start = gradle.contents.search(/^rootProject\.name\s*=/m);
    if (start < 0) return mod;
    const prefix = gradle.contents.slice(0, start);
    let rest = gradle.contents.slice(start);
    // Expoの置換で$`が設定ファイルの先頭部分に展開される。
    const repeats = name.replaceAll('$$', '').split('$`').length - 1;
    for (let i = 0; i < repeats && prefix.includes('\n'); i++) {
      const at = rest.indexOf(prefix);
      if (at < 0 || at > rest.indexOf('\n')) break;
      rest = rest.slice(at + prefix.length);
    }
    gradle.contents = prefix + rest.replace(/^.*/, `rootProject.name = '${mod.slug}'`);
    return mod;
  });
  return withStringsXml(config, (mod) => {
    // 表示名に複数の%があってもAndroidの書式指定として扱わない。
    const label = mod.modResults.resources.string?.find(item => item.$?.name === 'app_name');
    if (label?._?.includes('%')) label.$.formatted ??= 'false';
    return mod;
  });
}

module.exports = (config) => {
  config = withArchitectures(config);
  config = withSystemBars(config);
  config = withDisplayChanges(config);
  config = withAppName(config);
  config = withIosProjectName(config);
  config = withRustAndroid(config);
  return withXcodeProject(config, (mod) => {
    configureProject(mod.modResults);
    return mod;
  });
};
