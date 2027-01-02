'use strict';

const {createHash} = require('node:crypto');
const {lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} = require('node:fs');
const {basename, join, resolve} = require('node:path');
const {crc32} = require('node:zlib');
const {version} = require('../package.json');

const json = data => JSON.stringify(data, null, 2) + '\n';
const template = name => readFileSync(join(__dirname, 'template', name), 'utf8');

// Androidで生成するJavaとKotlinのパッケージ名に予約語を使わない。
const reserved = new Set(`
  abstract as assert boolean break byte case catch char class const continue default do double
  else enum extends false final finally float for fun goto if implements import in instanceof
  int interface is long native new null object package private protected public return short
  static strictfp super switch synchronized this throw throws transient true try typealias
  typeof val var void volatile when while
`.trim().split(/\s+/));

function readIcon(file) {
  let png;
  try {
    if (statSync(file).isFile()) png = readFileSync(file);
  } catch {
    // 作成先にファイルを置く前に入力を確認する。
  }
  if (!png) throw new Error('Use --icon with a readable file.');
  const invalid = new Error('Use --icon with a square PNG image.');
  if (png.length < 33 || !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      png.readUInt32BE(8) !== 13 || png.toString('latin1', 12, 16) !== 'IHDR' ||
      png.readUInt32BE(16) === 0 || png.readUInt32BE(16) !== png.readUInt32BE(20)) throw invalid;

  // 変換はExpoに任せ、コピー前に途中で切れたファイルや破損したチャンクを検出する。
  let data = false;
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const end = offset + length + 8;
    if (end + 4 > png.length || crc32(png.subarray(offset + 4, end)) !== png.readUInt32BE(end)) throw invalid;
    const type = png.toString('latin1', offset + 4, offset + 8);
    if (type === 'IDAT' && length) data = true;
    if (type === 'IEND') {
      if (data && length === 0 && end + 4 === png.length) return png;
      throw invalid;
    }
    offset = end + 4;
  }
  throw invalid;
}

exports.init = function init(destination, example = 'counter', appId, displayName, iconPath) {
  if (!['counter', 'form', 'notes', 'todo'].includes(example)) {
    throw new Error('Choose --template counter, --template form, --template notes or --template todo.');
  }
  if (appId !== undefined && (appId.length > 223 || !/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)+$/.test(appId) ||
      appId.split('.').some(part => reserved.has(part)))) {
    throw new Error('Use --app-id org.example.demo with at most 223 characters and two or more dot-separated names. Start each with a letter, use ASCII letters and digits, and avoid Java and Kotlin keywords.');
  }
  if (displayName !== undefined && (!displayName.trim() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(displayName))) {
    throw new Error('Use --name with a nonempty app name on a single line.');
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
  const identifier = appId ?? 'com.example.app' + suffix;
  const storage = example === 'notes' || example === 'todo';
  const icon = iconPath === undefined ? undefined : readIcon(iconPath);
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
        ...(storage && {'expo-sqlite': '58.0.20'}),
        'oxide-native': version,
        react: '19.3.0',
        'react-native': '0.88.2',
      },
    }),
    'app.json': json({
      expo: {
        name: displayName?.normalize('NFC') ?? name, slug, version: '0.1.0',
        ...(icon && {icon: './assets/icon.png'}),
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
    'index.js': storage
      ? template(example + '.js').replace('__APP_KEY__', appId ?? slug + '.' + suffix)
      : template('index.js'),
    '.gitignore': 'node_modules/\ntarget/\ngenerated/\n.expo/\ndist/\n/android/\n/ios/\n*.log\n.env*.local\n',
  };

  if (!existing) mkdirSync(dir, {recursive: true});
  mkdirSync(join(dir, 'src'));
  if (icon) {
    mkdirSync(join(dir, 'assets'));
    files['assets/icon.png'] = icon;
  }
  for (const [path, data] of Object.entries(files)) {
    writeFileSync(join(dir, path), data, {flag: 'wx'});
  }
  const reminder = appId ? '' : ` Before publishing, replace ${identifier} in app.json.`;
  console.log(`Created ${JSON.stringify(dir)}. Run these commands in the new directory\n
  npm install
  rustup target add wasm32-unknown-unknown
  npm start

Edit src/lib.rs and run npm test to check your changes.${reminder}`);
};
