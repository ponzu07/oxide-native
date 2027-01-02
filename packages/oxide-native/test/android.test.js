'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {AndroidConfig} = require('expo/config-plugins');
const plugin = require('../app.plugin');

async function runMod(name, mod, modResults, slug = 'my-app') {
  const config = plugin({name, slug});
  const result = await config.mods.android[mod]({...config, modRequest: {}, modResults});
  return result.modResults;
}

test('表示名に%があってもほかのAndroidの文字列を変更しない', async () => {
  const item = (name, text) => ({$: {name}, _: text});
  const label = '50% Off / 10% Off';
  const resources = {string: [item('app_name', label), item('points', '%d points')]};
  for (let pass = 0; pass < 2; pass++) {
    await runMod(label, 'strings', {resources});
    assert.deepEqual(resources.string, [
      {$: {name: 'app_name', formatted: 'false'}, _: label},
      item('points', '%d points'),
    ]);
  }
  const plain = {string: [item('app_name', 'メモ')]};
  await runMod('メモ', 'strings', {resources: plain});
  assert.deepEqual(plain.string, [item('app_name', 'メモ')]);
});

test('表示名に使った記号がGradleのプロジェクト名を壊さない', async () => {
  const source = "pluginManagement {\n}\n\nrootProject.name = 'app'\ninclude ':app'\n";
  for (const name of ['/', '?', '...', '図書館.', '$1 使用', 'A$&B', 'A$\x602']) {
    let contents = source;
    for (let pass = 0; pass < 2; pass++) {
      contents = AndroidConfig.Name.applyNameSettingsGradle({name}, contents);
      const gradle = await runMod(name, 'settingsGradle', {language: 'groovy', contents});
      contents = gradle.contents;
      assert.equal(contents, source.replace("'app'", "'my-app'"), name);
    }
  }
  // 名前の後に同じ行があっても、ほかの設定には触れない。
  const repeated = "\nrootProject.name = 'demo'\ninclude ':app'\ninclude ':test'\n";
  const name = 'A$\x60B$\x60C';
  const contents = AndroidConfig.Name.applyNameSettingsGradle({name}, repeated);
  const updated = await runMod(name, 'settingsGradle', {language: 'groovy', contents});
  assert.equal(updated.contents, repeated.replace("'demo'", "'my-app'"));
  const normal = await runMod('メモ', 'settingsGradle', {language: 'groovy', contents: source});
  assert.equal(normal.contents, source);
  const kotlin = await runMod('$1', 'settingsGradle', {language: 'kotlin', contents: source});
  assert.equal(kotlin.contents, source);
});
