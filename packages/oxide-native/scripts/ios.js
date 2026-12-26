'use strict';

const {execFileSync} = require('node:child_process');
const {copyFileSync, mkdirSync} = require('node:fs');
const {dirname} = require('node:path');
const {buildLibrary} = require('./cargo');

function rustTargets(platform, archs) {
  const targets = {
    iphoneos: {arm64: 'aarch64-apple-ios'},
    iphonesimulator: {arm64: 'aarch64-apple-ios-sim', x86_64: 'x86_64-apple-ios'},
  };
  return [...new Set(archs.trim().split(/\s+/))].map((arch) => {
    const target = targets[platform]?.[arch];
    if (!target) throw new Error(`Unsupported iOS architecture: ${platform}/${arch}`);
    return target;
  });
}

const phaseName = 'Build oxide-native Rust library';
const archive = '$(DERIVED_FILE_DIR)/liboxide_app.a';
const script = [
  'set -e',
  'if [ -f "$PROJECT_DIR/.xcode.env" ]; then . "$PROJECT_DIR/.xcode.env"; fi',
  'if [ -f "$PROJECT_DIR/.xcode.env.local" ]; then . "$PROJECT_DIR/.xcode.env.local"; fi',
  'export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"',
  'cd "$PROJECT_DIR/.."',
  'NODE_BINARY="${NODE_BINARY:-node}"',
  'SCRIPT=$("$NODE_BINARY" --print "require.resolve(\'oxide-native/scripts/ios.js\')")',
  '"$NODE_BINARY" "$SCRIPT" "$SCRIPT_OUTPUT_FILE_0"',
].join('\n');

function configureProject(project) {
  const {IOSConfig} = require('expo/config-plugins');
  const {uuid, target} = project.getTarget('com.apple.product-type.application');
  const phases = target.buildPhases;
  const section = project.hash.project.objects.PBXShellScriptBuildPhase;
  let ref = phases.find(({value}) => section?.[value]?.name === JSON.stringify(phaseName));
  if (!ref) {
    project.addBuildPhase([], 'PBXShellScriptBuildPhase', phaseName, uuid, {
      shellPath: '/bin/sh', shellScript: '',
    });
    ref = phases.pop();
    phases.unshift(ref);
  }
  const phase = project.hash.project.objects.PBXShellScriptBuildPhase[ref.value];
  // 依存するRustコードの変更はCargoが判定する。
  phase.alwaysOutOfDate = 1;
  phase.shellScript = JSON.stringify(script);
  phase.outputPaths = [JSON.stringify(archive)];

  const configs = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, target.buildConfigurationList);
  for (const [, {buildSettings}] of configs) {
    const flags = [buildSettings.OTHER_LDFLAGS ?? '"$(inherited)"'].flat();
    const library = JSON.stringify('"' + archive + '"');
    if (!flags.includes(library)) flags.push(library);
    buildSettings.OTHER_LDFLAGS = flags;
  }
}

if (require.main === module) {
  const {PLATFORM_NAME, ARCHS} = process.env;
  const output = process.argv[2];
  const archives = rustTargets(PLATFORM_NAME, ARCHS).map((target) => buildLibrary(target, 'staticlib'));
  mkdirSync(dirname(output), {recursive: true});
  if (archives.length === 1) copyFileSync(archives[0], output);
  else execFileSync('xcrun', ['lipo', '-create', ...archives, '-output', output], {stdio: 'inherit'});
}

module.exports = {configureProject, rustTargets};
