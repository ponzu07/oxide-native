'use strict';

const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const {existsSync, readFileSync} = fs;
const {basename, dirname, isAbsolute, resolve, sep} = require('node:path');

// 初回のコンパイルに失敗したローカル依存先は、成果物の一覧に載らない。
function localSources(workspace) {
  const metadata = execFileSync('cargo', [
    'metadata', '--format-version', '1', '--frozen', '--manifest-path', workspace,
    '--filter-platform', 'wasm32-unknown-unknown',
  ], {stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024});
  return JSON.parse(metadata).packages
    .filter(pkg => pkg.source === null)
    .flatMap(pkg => [pkg.manifest_path, ...pkg.targets.map(target => target.src_path)]);
}

// Cargoが記録した外部モジュールや、Rustに埋め込んだファイルも追跡する。
function compiledInputs(output) {
  const inputs = new Set();
  const info = output.replace(/\.(wasm|a)$/, '.d');
  if (!existsSync(info)) return inputs;
  const line = readFileSync(info, 'utf8').split('\n', 1)[0].trimEnd();
  // ビルド中に生成されるファイルを監視して再ビルドを繰り返さない。
  const target = resolve(dirname(output), '../..') + sep;
  for (const input of line.split(/(?<!\\) /).slice(1)) {
    if (!isAbsolute(input)) continue;
    // パッケージの外を参照するとCargoがsrc/../../を残す場合がある。
    const file = resolve(input.replaceAll('\\ ', ' '));
    if (file.startsWith(target)) continue;
    inputs.add(file);
  }
  return inputs;
}

exports.compiledInputs = compiledInputs;

// ファイルを置き換える保存方法でも次の変更を受け取れるように、親を監視する。
exports.watchSources = function watchSources(workspace, build, {onReady, failFast} = {}) {
  const watchers = new Map();
  let folders = new Map();
  let dependencies = new Set();
  let failed = false;
  let ready = false;
  let pending;
  let polling;
  let previousInputs;
  let closed = false;

  // 起動前はすべての入力を確認し、起動後は監視先が増えた分だけ保存の見落としを調べる。
  function editedDuringBuild(started, sources, watched) {
    const inputs = ready ? dependencies : new Set([...sources, ...dependencies]);
    for (const file of inputs) {
      if (ready && watched.has(file)) continue;
      const stat = fs.statSync(file, {throwIfNoEntry: false});
      if (stat ? Math.floor(stat.ctimeMs) > started : !failed && dependencies.has(file)) return true;
    }
    return false;
  }

  function rebuild() {
    const started = Date.now();
    const watched = dependencies;
    let result;
    try {
      result = build();
    } catch (error) {
      if (!ready && (failFast || !error.watchInputs?.size)) throw error;
      if (polling) poll();
      failed = true;
      console.error(error.message);
      dependencies = new Set(watched);
      for (const path of error.watchInputs ?? []) {
        dependencies.add(resolve(dirname(workspace), path));
      }
      let sources;
      try {
        sources = localSources(workspace);
      } catch {
        // Cargo.tomlの編集中もアプリと直前の依存先を監視する。
        sources = [resolve('Cargo.toml'), resolve('src/lib.rs')];
      }
      refresh({sources});
      if (editedDuringBuild(started, sources, watched)) return changed();
      if (!ready) console.log('Waiting for Rust changes before starting Expo…');
      return;
    }
    // ビルド中の追加や削除は、監視範囲を変える前に調べる。
    if (polling) poll();
    failed = false;
    refresh(result);
    if (editedDuringBuild(started, result.sources, watched)) return changed();
    if (!ready) {
      ready = true;
      onReady?.();
    }
  }

  function relevant(mode, file, path) {
    return file.endsWith('.rs') || file === 'Cargo.toml' || file === 'Cargo.lock' ||
      dependencies.has(path) || (failed && mode === 'tree');
  }

  function changed(dir, mode, event, file) {
    if (closed) return;
    if (file) {
      const path = resolve(dir, file);
      if (event === 'rename' && folders.has(path)) {
        // 同名で作り直したフォルダーは、配下も含めて監視し直す。
        for (const [name, {watcher}] of watchers) {
          if (name === path || name.startsWith(path + sep)) {
            watcher.close();
            watchers.delete(name);
          }
        }
      } else if (mode === 'parent' || !relevant(mode, file, path)) {
        return;
      }
    }
    clearTimeout(pending);
    pending = setTimeout(rebuild, 120);
  }

  // 監視枠を使い切った環境でも、ビルドに関係するファイルだけを定期確認する。
  function snapshot() {
    const inputs = new Map();
    function visit(dir, mode) {
      let entries;
      try {
        entries = fs.readdirSync(dir, {withFileTypes: true});
      } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return;
        throw error;
      }
      for (const entry of entries) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          if (mode === 'tree') visit(path, mode);
        } else if (relevant(mode, entry.name, path)) {
          const stat = fs.statSync(path, {bigint: true, throwIfNoEntry: false});
          if (stat) inputs.set(path, `${stat.ino}:${stat.ctimeNs}:${stat.mtimeNs}:${stat.size}`);
        }
      }
    }
    for (const [dir, mode] of folders) if (mode !== 'parent') visit(dir, mode);
    return inputs;
  }

  function closeWatchers() {
    for (const {watcher} of watchers.values()) watcher.close();
    watchers.clear();
  }

  function poll() {
    const current = snapshot();
    if (current.size !== previousInputs.size ||
        [...current].some(([path, stamp]) => previousInputs.get(path) !== stamp)) changed();
    previousInputs = current;
  }

  function startPolling(error) {
    if (closed || polling) return;
    closeWatchers();
    if (!['EMFILE', 'ENFILE', 'ENOSPC', 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM'].includes(error.code)) throw error;
    console.warn(`File watching unavailable (${error.code}). Polling Rust inputs.`);
    previousInputs = snapshot();
    polling = setInterval(poll, 500);
  }

  function refresh({sources, wasm}) {
    if (wasm) dependencies = compiledInputs(wasm);
    const root = dirname(workspace);
    const next = new Map([[root, 'files']]);
    // node_modulesやtargetを含むプロジェクト全体は再帰的に監視しない。
    for (const file of sources) {
      if (basename(file) === 'Cargo.toml') next.set(dirname(file), 'files');
    }
    // ビルド失敗時はCargoの一覧にまだ載らないファイルの追加をsrc以下で待つ。
    for (const file of sources) {
      const dir = dirname(file);
      if (!next.has(dir)) next.set(dir, failed || !dependencies.size ? 'tree' : 'files');
    }
    for (const file of dependencies) {
      const dir = dirname(file);
      if (!next.has(dir)) next.set(dir, 'files');
    }
    if (failed) {
      for (const [dir, mode] of folders) if (!next.has(dir)) next.set(dir, mode);
    }
    // 外部の参照先がまだなければ、存在する親までたどってフォルダーの作成を待つ。
    for (const [dir, mode] of next) {
      if (dir === root || mode === 'parent') continue;
      let parent = dirname(dir);
      while (!next.has(parent)) {
        next.set(parent, 'parent');
        if (!parent.startsWith(root + sep) && existsSync(parent)) break;
        parent = dirname(parent);
      }
    }
    folders = next;
    if (polling) {
      previousInputs = snapshot();
      return;
    }
    for (const [dir, mode] of folders) {
      const previous = watchers.get(dir);
      if (previous?.mode === mode || !existsSync(dir)) continue;
      let watcher;
      try {
        watcher = fs.watch(dir, {recursive: mode === 'tree'}, (event, file) =>
          changed(dir, mode, event, file));
      } catch (error) {
        return startPolling(error);
      }
      watcher.on('error', error => {
        if (watchers.get(dir)?.watcher !== watcher) return;
        startPolling(error);
        // 切り替え時に届かなかった変更も取り込む。
        changed();
      });
      previous?.watcher.close();
      watchers.set(dir, {watcher, mode});
    }
    for (const [dir, {watcher}] of watchers) {
      if (!folders.has(dir)) {
        watcher.close();
        watchers.delete(dir);
      }
    }
  }

  rebuild();
  return {
    close() {
      closed = true;
      clearTimeout(pending);
      clearInterval(polling);
      closeWatchers();
    },
  };
};
