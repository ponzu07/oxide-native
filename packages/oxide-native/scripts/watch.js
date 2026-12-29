'use strict';

const {execFileSync} = require('node:child_process');
const {existsSync, readFileSync, watch} = require('node:fs');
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
function compiledInputs(wasm) {
  const inputs = new Set();
  const info = wasm.replace(/\.wasm$/, '.d');
  if (!existsSync(info)) return inputs;
  const line = readFileSync(info, 'utf8').split('\n', 1)[0].trimEnd();
  // ビルド中に生成されるファイルを監視して再ビルドを繰り返さない。
  const target = resolve(dirname(wasm), '../..') + sep;
  for (const input of line.split(/(?<!\\) /).slice(1)) {
    if (!isAbsolute(input)) continue;
    // パッケージの外を参照するとCargoがsrc/../../を残す場合がある。
    const file = resolve(input.replaceAll('\\ ', ' '));
    if (file.startsWith(target)) continue;
    inputs.add(file);
  }
  return inputs;
}

// ファイルを置き換える保存方法でも次の変更を受け取れるように、親を監視する。
exports.watchSources = function watchSources(workspace, build, {onReady, failFast} = {}) {
  const watchers = new Map();
  let folders = new Map();
  let dependencies = new Set();
  let failed = false;
  let ready = false;
  let pending;

  function rebuild() {
    let result;
    try {
      result = build();
    } catch (error) {
      if (!ready && (failFast || !error.watchInputs?.size)) throw error;
      failed = true;
      console.error(error.message);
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
      if (!ready) console.log('Waiting for Rust changes before starting Expo…');
      return;
    }
    failed = false;
    refresh(result);
    if (!ready) {
      ready = true;
      onReady?.();
    }
  }

  function changed(dir, mode, event, file) {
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
      } else if (mode === 'parent') {
        return;
      } else if (!file.endsWith('.rs') && file !== 'Cargo.toml' && file !== 'Cargo.lock' &&
                 !dependencies.has(path) && !(failed && mode === 'tree')) {
        return;
      }
    }
    clearTimeout(pending);
    pending = setTimeout(rebuild, 120);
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
    for (const [dir, mode] of folders) {
      const previous = watchers.get(dir);
      if (previous?.mode === mode || !existsSync(dir)) continue;
      const watcher = watch(dir, {recursive: mode === 'tree'}, (event, file) =>
        changed(dir, mode, event, file));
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
      clearTimeout(pending);
      for (const {watcher} of watchers.values()) watcher.close();
    },
  };
};
