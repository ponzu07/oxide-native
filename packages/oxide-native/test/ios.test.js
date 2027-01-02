'use strict';

const assert = require('node:assert/strict');
const {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');
const {IOSConfig} = require('expo/config-plugins');
const plugin = require('../app.plugin');
const {configureProject, rustTargets} = require('../scripts/ios');

test('iOS実機とシミュレーターで同じarm64でもビルド先を分ける', () => {
  assert.deepEqual(rustTargets('iphoneos', 'arm64'), ['aarch64-apple-ios']);
  assert.deepEqual(rustTargets('iphonesimulator', 'arm64'), ['aarch64-apple-ios-sim']);
  assert.deepEqual(rustTargets('iphonesimulator', 'arm64 x86_64'), [
    'aarch64-apple-ios-sim', 'x86_64-apple-ios',
  ]);
  assert.throws(() => rustTargets('iphoneos', 'x86_64'), /Unsupported/);
  assert.throws(() => rustTargets('macosx', 'arm64'), /Unsupported/);
});

test('Expoで再生成してもアプリのビルド処理とリンク指定は1つで、既存の設定を残す', () => {
  const phases = [{value: 'source'}];
  const sections = {};
  const debug = {OTHER_LDFLAGS: ['"$(inherited)"', '"-ObjC"']};
  const release = {};
  const extension = {};
  const project = {
    hash: {project: {objects: {PBXShellScriptBuildPhase: sections}}},
    getTarget: () => ({uuid: 'app', target: {buildPhases: phases, buildConfigurationList: 'configs'}}),
    pbxXCConfigurationList: () => ({
      configs: {buildConfigurations: [{value: 'debug'}, {value: 'release'}]},
    }),
    pbxXCBuildConfigurationSection: () => Object.fromEntries(
      Object.entries({debug, release, extension}).map(([key, buildSettings]) =>
        [key, {isa: 'XCBuildConfiguration', buildSettings}]),
    ),
    addBuildPhase(files, type, name, uuid) {
      assert.equal(type, 'PBXShellScriptBuildPhase');
      assert.equal(uuid, 'app');
      sections.rust = {name: JSON.stringify(name)};
      phases.push({value: 'rust'});
    },
  };
  configureProject(project);
  configureProject(project);
  assert.deepEqual(phases.map(({value}) => value), ['rust', 'source']);
  const output = JSON.parse(sections.rust.outputPaths[0]);
  const link = JSON.stringify('"' + output + '"');
  assert.deepEqual(debug.OTHER_LDFLAGS, ['"$(inherited)"', '"-ObjC"', link]);
  assert.deepEqual(release.OTHER_LDFLAGS, ['"$(inherited)"', link]);
  assert.deepEqual(extension, {});
});

test('アイコンの設定先を数字だけの名前と先頭の0で識別する', async t => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'oxide ios '));
  t.after(() => rmSync(projectRoot, {recursive: true, force: true}));
  const dir = join(projectRoot, 'ios', '001.xcodeproj');
  mkdirSync(dir, {recursive: true});
  const file = join(dir, 'project.pbxproj');
  const original = `// !$*UTF8*$!
{
  objects = {
/* Begin PBXNativeTarget section */
    13B07F861A680F5B00A75B9A = {
      isa = PBXNativeTarget;
      name = 001;
      productName = 001;
    };
/* End PBXNativeTarget section */
  };
  PRODUCT_NAME = 001;
  OTHER = 001;
  name = 0012;
}
`;
  writeFileSync(file, original);
  const config = plugin({name: '第001章', slug: 'reader', icon: './assets/icon.png'});
  const apply = projectName => config.mods.ios.dangerous?.({...config, modRequest: {projectRoot, projectName}});
  await apply('Reader');
  assert.equal(readFileSync(file, 'utf8'), original);
  for (let pass = 0; pass < 2; pass++) {
    await apply('001');
    const project = IOSConfig.XcodeUtils.getPbxproj(projectRoot);
    const [, target] = IOSConfig.Target.findNativeTargetByName(project, '001');
    assert.equal(target.productName, '"001"');
    assert.equal(readFileSync(file, 'utf8'), original.replace(/(name|productName|PRODUCT_NAME) = 001;/g, '$1 = "001";'));
  }
});
