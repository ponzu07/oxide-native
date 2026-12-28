import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';

function adb(...args) {
  return execFileSync('adb', ['-e', ...args], {encoding: 'utf8', timeout: 40000, maxBuffer: 8 * 1024 * 1024});
}

export const shell = (...args) => adb('shell', ...args);

const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
function decode(value) {
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, name) =>
    entities[name] ?? String.fromCodePoint(Number(name.slice(1).replace(/^x/, '0x'))));
}

export function parseScreen(xml) {
  // 画面遷移中の途中で切れたXMLは操作に使わない。
  if (!xml.includes('</hierarchy>')) return [];
  return [...xml.matchAll(/<node [^>]+>/g)].map(([node]) => {
    // 店名などに二重引用符を含むと、Androidは属性を一重引用符で囲む。
    const fields = Object.fromEntries(
      [...node.matchAll(/([\w-]+)=(["'])(.*?)\2/g)].map(([, k, , v]) => [k, decode(v)]),
    );
    const [l, t, r, b] = fields.bounds.match(/-?\d+/g).map(Number);
    return {...fields, x: Math.floor((l + r) / 2), y: Math.floor((t + b) / 2)};
  });
}

export async function waitForScreen(app, label, ready = () => true, attempts = 5) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await wait(300);
    const items = parseScreen(adb('exec-out', 'uiautomator', 'dump', '/dev/tty'))
      .filter(n => n.package === app || n.package === 'host.exp.exponent');
    if (items.some(n => n.text === label || n['content-desc'] === label) && ready(items)) return items;
  }
  throw new Error(`Timed out waiting for "${label}" on the emulator`);
}
