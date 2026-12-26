'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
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
