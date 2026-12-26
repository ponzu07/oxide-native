import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

function shell(...args) {
  return execFileSync('adb', ['-e', 'shell', ...args], {encoding: 'utf8', timeout: 20000});
}

function screen() {
  shell('uiautomator', 'dump', '/data/local/tmp/oxide-counter.xml');
  const xml = shell('cat', '/data/local/tmp/oxide-counter.xml');
  const items = [...xml.matchAll(/<node [^>]+>/g)].map(([node]) =>
    Object.fromEntries([...node.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])));
  return items.filter(({package: app}) =>
    app === 'host.exp.exponent' || app === 'dev.oxidenative.counter');
}

function find(items, label) {
  const item = items.find((node) => node.text === label || node['content-desc'] === label);
  assert.ok(item, `Missing "${label}" on the emulator`);
  return item;
}

function center(item) {
  const [left, top, right, bottom] = item.bounds.match(/\d+/g).map(Number);
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
}

let items = screen();
const app = find(items, '0').package;
for (const [button, expected] of [['+', '1'], ['-', '0'], ['-', '-1'], ['+', '0']]) {
  shell('input', 'tap', ...center(find(items, button)));
  items = screen();
  assert.equal(find(items, expected).package, app);
  console.log(`${app} ${button} → ${expected}`);
}
shell('input', 'swipe', ...center(find(items, '+')), ...center(find(items, '-')), 350);
assert.equal(find(screen(), '0').package, app);
console.log(`${app} drag → 0`);
