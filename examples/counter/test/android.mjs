import assert from 'node:assert/strict';
import {shell, waitForScreen} from '../../../scripts/android.mjs';

const screen = (label, ready, attempts) =>
  waitForScreen('dev.oxidenative.counter', label, ready, attempts);

function find(items, label) {
  const item = items.find((node) => node.text === label || node['content-desc'] === label);
  assert.ok(item, `Missing "${label}" on the emulator`);
  return item;
}

const increment = process.argv.includes('--increment');
let items = await screen('0', nodes => nodes.some(node => node['content-desc'] === '+'), 20);
const app = find(items, '0').package;

async function tap(button, expected) {
  const {x, y} = find(items, button);
  shell('input', 'tap', x, y);
  items = await screen(expected);
  assert.equal(find(items, expected).package, app);
  console.log(`${app} ${button} → ${expected}`);
}

// READMEのホットリロードの例では、1を表示したままRust側を変更する。
await tap('+', '1');
if (!increment) {
  await tap('-', '0');
  await tap('-', '-1');
  await tap('+', '0');
  const plus = find(items, '+');
  const minus = find(items, '-');
  shell('input', 'swipe', plus.x, plus.y, minus.x, minus.y, 350);
  assert.equal(find(await screen('0'), '0').package, app);
  console.log(`${app} drag → 0`);
}

if (!increment && process.argv.includes('--keys')) {
  for (const [move, button, activate, expected] of [
    ['TAB', '-', 'ENTER', '-1'],
    ['DPAD_RIGHT', '+', 'DPAD_CENTER', '0'],
    ['DPAD_LEFT', '-', 'SPACE', '-1'],
    ['TAB', '+', 'ENTER', '0'],
  ]) {
    shell('input', 'keyevent', 'KEYCODE_' + move);
    const focused = await screen(button, nodes =>
      nodes.some(node => node['content-desc'] === button && node.focused === 'true'));
    const target = focused.find(node => node.focused === 'true');
    assert.equal(target.package, app);
    assert.equal(target.clickable, 'true');
    shell('input', 'keyevent', 'KEYCODE_' + activate);
    assert.equal(find(await screen(expected), expected).package, app);
    console.log(`${app} ${move} → ${button} ${activate} → ${expected}`);
  }
}
