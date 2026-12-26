'use strict';

exports.converted = function converted(wasm) {
  // Rustのメモリは呼び出し中に広がるため、バッファは戻ってから取得する。
  function read(length) {
    if (!length) return [];
    const offset = wasm.oxide_output();
    return new Float64Array(wasm.memory.buffer, offset, length);
  }
  return {
    start: () => read(wasm.oxide_start()),
    event: (id, phase, x, y) => read(wasm.oxide_event(id, phase, x, y)),
    save() {
      const length = wasm.oxide_save();
      const offset = wasm.oxide_state();
      return new Uint8Array(wasm.memory.buffer, offset, length).slice();
    },
    restore(bytes) {
      const offset = wasm.oxide_input(bytes.length);
      new Uint8Array(wasm.memory.buffer, offset, bytes.length).set(bytes);
      return read(wasm.oxide_restore(bytes.length));
    },
  };
};
