import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {shell, waitForScreen} from '../../../scripts/android.mjs';

const screen = (...args) => waitForScreen('dev.oxidenative.todo', ...args);

function buttonFor(label, title) {
  const toggle = label === '○' || label === '✓';
  const name = title ? title + 'を' + (toggle ? '完了' : label) : label;
  return nodes => nodes.find(n => n['content-desc'] === name &&
    (!toggle || (n.checkable === 'true' && n.checked === String(label === '✓'))));
}

let items = await screen('マイタスク');
function find(label) {
  const item = items.find(n => n['content-desc'] === label || n.text === label);
  assert.ok(item, `Missing "${label}"`);
  return item;
}

function press(label, title) {
  const button = buttonFor(label, title)(items);
  assert.ok(button, `Missing button "${label}"`);
  shell('input', 'tap', button.x, button.y);
}

async function restart(ready) {
  shell('am', 'force-stop', app);
  await wait(1200);
  if (app === 'host.exp.exponent') {
    shell("am start -W -a android.intent.action.VIEW -d 'exp://127.0.0.1:8081?__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1' host.exp.exponent");
  } else {
    shell('am', 'start', '-W', '-n', app + '/.MainActivity');
  }
  items = await screen('マイタスク', ready, 10);
}

const app = find('マイタスク').package;
const display = process.argv.includes('--display');
const submit = process.argv.includes('--submit');
if (display) assert.equal(app, 'dev.oxidenative.todo', '表示設定の変更にはAPKを使用してください');

async function confirm(label, value) {
  if (submit) {
    shell('input', 'keyevent', 'KEYCODE_ENTER');
  } else {
    items = await screen(label, nodes => nodes.some(n => n.class === 'android.widget.EditText' && n.text === value));
    press(label);
  }
}

const title = 'Test' + Date.now();
const field = find('新しいタスク');
assert.equal(field.class, 'android.widget.EditText');
shell('input', 'tap', field.x, field.y);
await wait(800);
shell('input', 'text', title);
await confirm('追加', title);
items = await screen(title, buttonFor('編集', title));
console.log(app, submit ? '決定キーで追加' : 'ボタンで追加');
press('編集', title);
items = await screen('保存');
const editor = find(title);
assert.equal(editor.class, 'android.widget.EditText');
if (editor.focused !== 'true') {
  shell('input', 'tap', editor.x, editor.y);
  items = await screen('保存', nodes => nodes.some(n => n.text === title && n.focused === 'true'));
}
shell('input', 'keyevent', 'KEYCODE_MOVE_END');
shell('input', 'text', 'X');
const edited = title + 'X';
await confirm('保存', edited);
items = await screen(edited, buttonFor('○', edited));
press('○', edited);
items = await screen(edited, buttonFor('✓', edited));
press('未完了');
const missing = nodes => !nodes.some(n => n.text === edited);
items = await screen('マイタスク', missing);
assert.equal(find('未完了').selected, 'true');
press('完了');
items = await screen(edited, buttonFor('✓', edited));
assert.equal(find('完了').selected, 'true');
console.log(app, submit ? '決定キーで編集・完了・絞り込み' : 'ボタンで編集・完了・絞り込み');
await restart(buttonFor('✓', edited));
if (process.argv.includes('--back')) {
  press('完了');
  items = await screen(edited, buttonFor('編集', edited));
  assert.equal(find('完了').selected, 'true');
  press('編集', edited);
  await screen('保存');
  shell('input', 'keyevent', 'KEYCODE_BACK');
  items = await screen('追加', buttonFor('編集', edited));
  assert.equal(find('完了').selected, 'true');
  shell('input', 'keyevent', 'KEYCODE_BACK');
  items = await screen('すべて', nodes => nodes.some(n =>
    n['content-desc'] === 'すべて' && n.selected === 'true'));
  console.log(app, '戻る操作で編集と絞り込みを順番に解除');
}
press('✓', edited);
items = await screen(edited, buttonFor('○', edited));
console.log(app, '再起動後の復元・未完了に戻す');
press('削除', edited);
items = await screen('元に戻す', missing);
press('元に戻す');
items = await screen(edited, buttonFor('削除', edited));
press('削除', edited);
await screen('元に戻す', missing);
await restart();
assert.ok(missing(items));
console.log(app, '削除・取り消し・再起動後の削除確認');

if (display) {
  const font = shell('settings', 'get', 'system', 'font_scale').trim();
  const density = shell('wm', 'density');
  const override = density.match(/Override density: (\d+)/)?.[1];
  const dpi = Number(override ?? density.match(/Physical density: (\d+)/)?.[1]);
  assert.ok(dpi > 0);
  const draft = 'Draft' + Date.now();
  const input = find('新しいタスク');
  shell('input', 'tap', input.x, input.y);
  await wait(800);
  shell('input', 'text', draft);
  if (/mInputShown=true/.test(shell('dumpsys', 'input_method'))) shell('input', 'keyevent', 'KEYCODE_BACK');
  const hasDraft = nodes => nodes.some(n => n.class === 'android.widget.EditText' && n.text === draft);
  items = await screen('マイタスク', hasDraft);
  const initial = find('マイタスク').bounds;
  async function checkResized() {
    const previous = find('マイタスク').bounds;
    items = await screen('マイタスク', nodes =>
      hasDraft(nodes) && nodes.some(n => n.text === 'マイタスク' && n.bounds !== previous), 10);
  }
  try {
    shell('settings', 'put', 'system', 'font_scale', Number(font) === 1.3 ? '1.0' : '1.3');
    await checkResized();
    shell('wm', 'density', dpi + 30);
    await checkResized();
  } finally {
    try {
      shell('wm', 'density', override ?? 'reset');
    } finally {
      // Android10では文字サイズの反映中に設定を削除すると、初期値が書き戻される。
      shell('settings', 'put', 'system', 'font_scale', font === 'null' ? '1.0' : font);
      try {
        await screen('マイタスク', nodes =>
          hasDraft(nodes) && nodes.some(n => n.text === 'マイタスク' && n.bounds === initial), 10);
      } finally {
        if (font === 'null') shell('settings', 'delete', 'system', 'font_scale');
      }
    }
  }
  await restart();
  assert.ok(!hasDraft(items));
  assert.equal(shell('settings', 'get', 'system', 'font_scale').trim(), font);
  console.log(app, '文字サイズと表示密度の変更中は下書きを保持し、再起動後は破棄');
}
