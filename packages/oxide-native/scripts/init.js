'use strict';

const {createHash} = require('node:crypto');
const {lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync} = require('node:fs');
const {basename, join, resolve} = require('node:path');
const {version} = require('../package.json');

const json = data => JSON.stringify(data, null, 2) + '\n';
const template = name => readFileSync(join(__dirname, 'template', name), 'utf8');

exports.init = function init(destination, example = 'counter') {
  if (!['counter', 'form', 'notes'].includes(example)) {
    throw new Error('Choose --template counter, --template form or --template notes.');
  }
  const dir = resolve(destination);
  const existing = lstatSync(dir, {throwIfNoEntry: false});
  if (existing && (!existing.isDirectory() || readdirSync(dir).length)) {
    throw new Error('Choose a new or empty directory. No files were changed.');
  }
  // 日本語や区切り文字だけが異なるアプリを同じ端末で試せるようにする。
  const name = basename(dir).normalize('NFC');
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 12);
  const words = name.toLowerCase().match(/[a-z0-9]+/g)?.join('-') || '';
  const slug = !words || /[^\x20-\x7e]/.test(name) || words.length > 48
    ? (words.slice(0, 32).replace(/-$/, '') || 'app') + '-' + suffix
    : words;
  const identifier = 'com.example.app' + suffix;
  const files = {
    'package.json': json({
      name: slug,
      version: '0.1.0',
      private: true,
      main: 'index.js',
      scripts: {
        start: 'oxide-native start',
        test: 'cargo test --lib',
        'build:js': 'oxide-native build',
        android: 'expo run:android --variant release --no-bundler',
        ios: 'expo run:ios --configuration Release --no-bundler',
      },
      dependencies: {
        expo: '58.1.5',
        ...(example === 'notes' && {'expo-sqlite': '58.0.20'}),
        'oxide-native': version,
        react: '19.3.0',
        'react-native': '0.88.2',
      },
    }),
    'app.json': json({
      expo: {
        name, slug, version: '0.1.0',
        ios: {bundleIdentifier: identifier},
        android: {package: identifier},
        plugins: ['oxide-native'],
      },
    }),
    'Cargo.toml': `[package]
name = "app-${slug}"
version = "0.1.0"
edition = "2024"
publish = false

[lib]
crate-type = ["cdylib", "staticlib"]

[dependencies]
oxide-native = "=${version}"
serde = { version = "1", features = ["derive"] }

[workspace]

[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"
strip = "debuginfo"
`,
    'src/lib.rs': template(example === 'counter' ? 'lib.rs' : example + '.rs'),
    'index.js': example === 'notes'
      ? template('notes.js').replace('__APP_KEY__', slug + '.' + suffix)
      : template('index.js'),
    '.gitignore': 'node_modules/\ntarget/\ngenerated/\n.expo/\ndist/\n/android/\n/ios/\n*.log\n.env*.local\n',
  };

  if (!existing) mkdirSync(dir, {recursive: true});
  mkdirSync(join(dir, 'src'));
  for (const [path, data] of Object.entries(files)) {
    writeFileSync(join(dir, path), data, {flag: 'wx'});
  }
  console.log(`Created ${JSON.stringify(dir)}. Run these commands in the new directory\n
  npm install
  rustup target add wasm32-unknown-unknown
  npm start

Edit src/lib.rs and run npm test to check your changes. Before publishing, replace ${identifier} in app.json.`);
};
