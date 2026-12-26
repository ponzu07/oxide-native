'use strict';

const {converted} = require('oxide-native/src/converted');
const app = converted(require('./generated/app.mjs'));
app.start();
const tap = () => {
  app.event(5, 0, 0, 0);
  return app.event(5, 2, 0, 0);
};
if (tap()[0] !== 2) throw new Error('Expected a counter text change');
for (let i = 0; i < 1000; i++) tap();
const count = 10000;
const begin = performance.now();
for (let i = 0; i < count; i++) tap();
console.log(`Node, tap → changes, ${count} taps: ${((performance.now() - begin) * 1000 / count).toFixed(2)} µs/tap`);
