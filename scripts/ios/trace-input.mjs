import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';

assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
assert.equal(process.env.RUNNER_OS, 'macOS');

function insert(file, before, after) {
  const source = readFileSync(file, 'utf8');
  assert.equal(source.split(before).length, 2, before);
  writeFileSync(file, source.replace(before, () => after));
}

// 使い捨てのシミュレーターで、見本の入力通知と保存した文字数だけを比較する。
writeFileSync('apps/catima/lib/observe-test.js', String.raw`
const db = require('expo-sqlite').openDatabaseSync('oxide-lengths.db');
db.execSync('CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, line TEXT)');
db.execSync('CREATE TABLE IF NOT EXISTS launches(id INTEGER PRIMARY KEY)');
const boot = db.runSync('INSERT INTO launches DEFAULT VALUES').lastInsertRowId;
const group = boot % 5 === 0 ? 'mixed' : 'numbers';
const expected = group === 'mixed' ? 'BK-000159' : '000314159';
let keys = 0;
const started = Date.now();
let pending = [];
function flush() {
  const line = 'OXIDE_SAMPLE ' + JSON.stringify(pending);
  pending = [];
  db.runSync('INSERT INTO samples(line) VALUES (?)', line);
}
function trace(...items) {
  if (!pending.length) setTimeout(flush, 300);
  pending.push([Date.now()-started, ...items]);
}
trace.group = group;
trace.input = (type, payload) => {
  if (type === 'topKeyPress') trace('keyCheck', keys, expected[keys++] === payload.key);
  if (type === 'topChange') trace('prefix', keys, expected.startsWith(payload.text));
  if (type === 'topSelectionChange') trace('caret', payload.selection?.start, payload.selection?.end);
};
trace('start', boot, group);
module.exports = trace;
`, {flag: 'wx'});

const view = 'apps/catima/lib/presentation.js';
const ctrl = 'apps/catima/lib/controller.js';
const storage = 'apps/catima/lib/storage.js';
for (const file of [view, ctrl, storage]) {
  insert(file, "'use strict';", "'use strict';\nconst trace = require('./observe-test');");
}
insert(storage, 'revision++;', `revision++;
      if (wallet.cards.length === 1) {
        const row = db.getFirstSync('SELECT body FROM wallet WHERE id = 1');
        const saved = JSON.parse(row.body).cards[0].cardid;
        const expected = trace.group === 'mixed' ? 'BK-000159' : '000314159';
        trace('sqlite', trace.group, saved.length, saved === expected, saved === '0');
      }`);
insert(view, 'registerEventHandler: (...args) => fabric.registerEventHandler(...args),', `
    registerEventHandler: handler => fabric.registerEventHandler((target, type, payload) => {
      if (target?.props?.placeholder === '会員番号') trace.input(type, payload);
      if (target?.kind === 5 && !type.startsWith('topTouch')) {
        trace('native', target.id, type, payload?.eventCount, payload?.text?.length,
          target.eventCount, target.value?.length);
      }
      if (target?.kind === 4 && type === 'topTouchEnd') trace('tap', target.id);
      handler(target, type, payload);
    }),`);
insert(view, 'dispatchCommand: (...args) => fabric.dispatchCommand(...args),', `
    dispatchCommand(node, action, params) {
      if (action === 'setTextAndSelection') trace('write', params[0], params[1]?.length);
      fabric.dispatchCommand(node, action, params);
    },`);
insert(ctrl, 'typing = true;', "trace('change', id, value?.length);\n        typing = true;");
insert(ctrl, 'const next = JSON.parse(engine.store());', `const next = JSON.parse(engine.store());
    trace('commit', next.page, next.draft?.store?.length, next.draft?.cardid?.length, next.wallet?.cards?.[0]?.cardid?.length);`);
insert(ctrl, 'if (typing) state = JSON.parse(engine.store());', `if (typing) {
      state = JSON.parse(engine.store());
      trace('before tap', state.draft?.store?.length, state.draft?.cardid?.length);
    }`);

const file = 'scripts/ios/SmokeTests.swift';
const test = readFileSync(file, 'utf8');
const start = test.indexOf('            find("最初のカードを追加", timeout: 120)');
const after = test.indexOf('            find("保存").tap()', start);
const end = test.indexOf('        default:', after);
assert(start > 0 && after > start && end > after);
const fill = test.slice(start, after)
  .replace('("会員番号", "000314159")', '("会員番号", expected)')
  .replace('field.typeText(value)', `field.typeText(value)
                let early = field.value as? String
                print("OXIDE_EARLY", round, name, early?.count ?? -1, early == value)`)
  .replace('XCTAssertTrue(filled.waitForExistence(timeout: 5), app.debugDescription)',
    'if !filled.waitForExistence(timeout: 5) { errors += 1 }')
  .replace('XCTAssertEqual(field.value as? String, value)', `
                let actual = field.value as? String
                print("OXIDE_CHECK", round, name, actual?.count ?? -1, actual == value)
                if actual != value { errors += 1 }`)
  .replace('XCTAssertEqual(editorField(name).value as? String, value)', `
                let restored = editorField(name).value as? String
                print("OXIDE_RESTORED", round, name, restored?.count ?? -1, restored == value)
                if restored != value { errors += 1 }`);
assert(fill.includes('("会員番号", expected)') && fill.includes('OXIDE_RESTORED'));
writeFileSync(file, test.slice(0, start) + `
            var errors = 0
            let rounds = 30
            for round in 1...rounds {
                let expected = round % 5 == 0 ? "BK-000159" : "000314159"
                print("OXIDE_ROUND", round)
${fill}
                find("保存").tap()
                find("☆")
                let number = app.staticTexts.matching(NSPredicate(format: "label == %@", expected)).firstMatch
                let correct = number.waitForExistence(timeout: 3)
                print("OXIDE_SAVED", round, correct)
                if !correct { errors += 1 }
                find("削除").tap()
                find("削除する").tap()
                find("最初のカードを追加")
                if round < rounds {
                    app.terminate()
                    try launch()
                }
            }
            XCTAssertEqual(errors, 0)
` + test.slice(end));
