import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

function shell(...args) {
  return execFileSync('adb', ['-e', 'shell', ...args], {encoding: 'utf8', timeout: 40000});
}

function screen() {
  shell('uiautomator', 'dump', '/data/local/tmp/oxide-todo.xml');
  const xml = shell('cat', '/data/local/tmp/oxide-todo.xml');
  const items = [...xml.matchAll(/<node [^>]+>/g)].map(([node]) => {
    const attrs = Object.fromEntries([...node.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
    const [l, t, r, b] = attrs.bounds.match(/\d+/g).map(Number);
    return {...attrs, x: Math.floor((l + r) / 2), y: Math.floor((t + b) / 2)};
  });
  return items.filter(({package: app}) => app === 'host.exp.exponent' || app === 'dev.oxidenative.todo');
}

let items = screen();
function find(label) {
  const item = items.find(n => n['content-desc'] === label || n.text === label);
  assert.ok(item, `Missing "${label}"`);
  return item;
}

function press(label, title) {
  const y = title && find(title).y;
  const button = items.find(n => n['content-desc'] === label && (!title || Math.abs(n.y - y) <= 2));
  assert.ok(button, `Missing button "${label}"`);
  shell('input', 'tap', button.x, button.y);
}

async function restart() {
  shell('am', 'force-stop', app);
  await wait(1200);
  if (app === 'host.exp.exponent') {
    shell("am start -W -a android.intent.action.VIEW -d 'exp://127.0.0.1:8081?__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1' host.exp.exponent");
  } else {
    shell('am', 'start', '-W', '-n', app + '/.MainActivity');
  }
  for (let retry = 0; retry < 10; retry++) {
    await wait(1000);
    items = screen();
    if (items.some(n => n.text === 'マイタスク')) return;
  }
  throw new Error('ToDo failed to restart');
}

const app = find('マイタスク').package;
const title = 'Test' + Date.now().toString().slice(-5);
const field = find('新しいタスク');
assert.equal(field.class, 'android.widget.EditText');
shell('input', 'tap', field.x, field.y);
await wait(800);
shell('input', 'text', title);
await wait(300);
press('追加');
items = screen();
find(title);
console.log(app, '追加');
press('編集', title);
items = screen();
assert.equal(find(title).class, 'android.widget.EditText');
shell('input', 'keyevent', 'KEYCODE_MOVE_END');
shell('input', 'text', 'X');
await wait(300);
press('保存');
items = screen();
const edited = title + 'X';
press('○', edited);
items = screen();
press('未完了');
items = screen();
assert.ok(!items.some(n => n.text === edited));
press('完了');
items = screen();
find(edited);
console.log(app, '編集・完了・絞り込み');
await restart();
press('✓', edited);
items = screen();
console.log(app, '再起動後の復元・未完了に戻す');
press('削除', edited);
items = screen();
assert.ok(!items.some(n => n.text === edited));
press('元に戻す');
items = screen();
press('削除', edited);
await restart();
assert.ok(!items.some(n => n.text === edited));
console.log(app, '削除・取り消し・再起動後の削除確認');
