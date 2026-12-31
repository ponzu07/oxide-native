'use strict';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

exports.converted = function converted(wasm) {
  // Rustのメモリは呼び出し中に広がるため、バッファは戻ってから取得する。
  function read(length) {
    if (!length) return [];
    const offset = wasm.oxide_output();
    return new Float64Array(wasm.memory.buffer, offset, length);
  }

  function write(bytes) {
    const offset = wasm.oxide_input(bytes.length);
    new Uint8Array(wasm.memory.buffer, offset, bytes.length).set(bytes);
    return bytes.length;
  }

  function state(length) {
    const offset = wasm.oxide_state();
    return new Uint8Array(wasm.memory.buffer, offset, length);
  }

  return {
    memory: wasm.memory,
    start: () => read(wasm.oxide_start()),
    event: (id, phase, x, y) => read(wasm.oxide_event(id, phase, x, y)),
    change: (id, text) => read(wasm.oxide_change(id, write(encoder.encode(text)))),
    load: (json) => read(wasm.oxide_load(write(encoder.encode(json)))),
    store() {
      const length = wasm.oxide_store();
      return length ? decoder.decode(state(length)) : '';
    },
    save: () => state(wasm.oxide_save()).slice(),
    restore: (bytes) => read(wasm.oxide_restore(write(bytes))),
  };
};
