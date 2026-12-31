const drawing = require('oxide-native/src/fabric');
const create = drawing.createRenderer;
let send;
drawing.createRenderer = (dispatch, fabric, ...args) => {
  const trace = [];
  let batch;
  let fixes = 0;
  const mirror = {};
  for (const name of ['appendChild','cloneNodeWithNewChildren','cloneNodeWithNewProps','completeRoot','createNode','dispatchCommand','setNativeProps']) {
    mirror[name] = (...params) => fabric[name](...params);
  }
  mirror.registerEventHandler = receive => fabric.registerEventHandler((node, kind, update) => {
    const before = node?.value;
    const record = node?.props?.placeholder === 'Name' && (kind === 'topChange' || kind === 'topSelectionChange');
    if (record) {
      const {eventCount, text, selection} = update;
      trace.push([kind === 'topChange' ? 'C' : 'S', eventCount, text?.length, selection?.start, selection?.end].join('/'));
      if (trace.length > 10) trace.shift();
      clearTimeout(batch);
      batch = setTimeout(() => send?.(trace.join(' ')), 90);
    }
    receive(node, kind, update);
    if (record && kind === 'topChange' && !before && update.text === '東京📚本店A') {
      fixes++;
      if (fixes === 2) {
        const end = update.text.length;
        fabric.dispatchCommand(node.node, 'setTextAndSelection', [update.eventCount, null, end, end]);
        trace.push('end');
      }
    }
  });
  return create(dispatch, mirror, ...args);
};
const {register} = require('oxide-native');
register(__DEV__ ? require('./generated/app.mjs') : null, undefined, {
  subscribe(callback) {
    send = callback;
    return () => { send = undefined; };
  },
});
if (__DEV__ && module.hot) module.hot.accept();
