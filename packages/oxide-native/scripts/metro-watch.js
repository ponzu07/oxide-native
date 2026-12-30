'use strict';

const fs = require('node:fs');
const {EventEmitter} = require('node:events');
const {basename, join, relative, sep} = require('node:path');
const {isMainThread} = require('node:worker_threads');

// Metroはディレクトリごとに監視を登録する。親の更新時刻だけでは既存ファイルの編集を拾えない。
function entries(dir) {
  const result = new Map();
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return result;
    throw error;
  }
  for (const name of files) {
    const info = fs.lstatSync(join(dir, name), {bigint: true, throwIfNoEntry: false});
    if (!info) continue;
    result.set(name, info.isDirectory() ? info.ino :
      `${info.ino}:${info.ctimeNs}:${info.mtimeNs}:${info.size}`);
  }
  return result;
}

function poll(path, options, listener) {
  const watcher = new EventEmitter();
  if (listener) watcher.on('change', listener);
  let closed = false;
  const buffer = options === 'buffer' || options?.encoding === 'buffer';
  const emit = (event, name) => {
    if (!closed) watcher.emit('change', event, buffer ? Buffer.from(name) : name);
  };
  // 依存パッケージやビルドの中間ファイルを毎秒走査しない。
  const slow = relative(process.cwd(), path).split(sep)
    .some(part => part === 'node_modules' || part === 'target' || part === '.git');
  const interval = slow ? 30000 : 500;
  let handle, stop;
  watcher.close = () => {
    if (closed) return;
    closed = true;
    stop();
    process.nextTick(() => watcher.emit('close'));
  };
  if (fs.statSync(path).isDirectory()) {
    let previous = entries(path);
    handle = setInterval(() => {
      let next;
      try {
        next = entries(path);
      } catch (error) {
        watcher.close();
        watcher.emit('error', error);
        return;
      }
      for (const name of previous.keys()) if (!next.has(name)) emit('rename', name);
      for (const [name, stamp] of next) {
        if (!previous.has(name)) emit('rename', name);
        else if (previous.get(name) !== stamp) emit('change', name);
      }
      previous = next;
    }, interval);
    stop = () => clearInterval(handle);
  } else {
    const changed = () => emit('change', basename(path));
    handle = fs.watchFile(path, {interval}, changed);
    stop = () => fs.unwatchFile(path, changed);
  }
  watcher.ref = () => { handle.ref(); return watcher; };
  watcher.unref = () => { handle.unref(); return watcher; };
  if (options?.persistent === false) watcher.unref();
  return watcher;
}

// Expoの起動プロセスだけで使う。通常の監視が使える場所には手を加えない。
if (isMainThread && process.argv[1]?.endsWith(sep + join('expo', 'bin', 'cli'))) {
  const watch = fs.watch;
  let warned = false;
  fs.watch = function (path, options, listener) {
    try {
      return watch.apply(this, arguments);
    } catch (error) {
      if (!['ENOSPC', 'EMFILE', 'ENFILE'].includes(error.code) ||
          typeof path !== 'string' || options?.recursive || options?.signal) throw error;
      if (!warned) {
        console.warn(`File watching unavailable in Expo (${error.code}). Polling for changes.`);
        warned = true;
      }
      return poll(path, options, typeof options === 'function' ? options : listener);
    }
  };
}
