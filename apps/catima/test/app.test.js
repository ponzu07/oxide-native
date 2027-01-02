'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {decodeBackup, encodeBackup, parseShareUrl, shareUrl} = require('../lib/transfer');
const {decode} = require('./decode');
const {scanned} = require('../lib/scan');
const {boot} = require('./harness');
const {barcodePng} = require('../lib/barcode');
const {photoKey} = require('../lib/photos');
const {exportBackup} = require('../lib/backup');

test('公開版でカードの登録、再起動、提示、残高、グループ、保管、削除を操作できる', async () => {
  const db = {};
  const a = await boot(db);
  a.tap('＋ カードを追加');
  a.type('店名', '書店');
  a.type('会員番号', '00314159');
  a.tap('バーコード形式    なし  ›');
  a.tap('QRコード');
  a.tap('残高・期限・グループ');
  a.type('新しいグループ', '買い物');
  a.tap('追加');
  a.tap('保存');
  assert.equal(a.state().page, 'Detail');
  assert.equal(JSON.parse(db.value).cards[0].balance, '0');
  a.tap('QRコード を表示');
  assert.match(a.image.uri, /^data:image\/png;base64,/);
  assert.equal(a.back(), true);
  assert.equal(a.image, undefined);
  a.tap('お気に入りに追加');
  a.tap('残高を変更');
  a.type('増減する金額・ポイント', '4.25');
  a.tap('加算する');
  assert.deepEqual(Object.keys(JSON.parse(db.value)).sort(), ['cards', 'groups']);
  const b = await boot(db);
  b.tap('グループ');
  b.tap('買い物   1');
  b.tap('★ 書店');
  assert.equal(b.state().wallet.cards[0].balance, '4.25');
  b.tap('アーカイブ');
  b.tap('保管');
  b.tap('★ 書店');
  b.tap('削除');
  b.tap('削除する');
  assert.equal(JSON.parse(db.value).cards.length, 0);
  assert.equal(b.back(), false);
});

for (const platform of ['ios', 'android']) {
  test(platform + 'で画面ごとに見出しを1つ伝え、カード詳細と提示では店名を読む', async () => {
    const app = await boot({value: JSON.stringify(fixture())}, undefined, {}, platform);
    const title = label => assert.deepEqual(app.headings(), [label]);
    title('Catima');
    app.tap('★ こもれび書店');
    title('こもれび書店');
    app.tap('QRコード を表示');
    title('こもれび書店');
    app.tap('閉じる');
    title('こもれび書店');
    app.tap('編集');
    title('カードを編集');
    app.tap('残高・期限・グループ');
    title('カードを編集');
    app.tap('カード');
    app.type('店名', '港の書店📚');
    app.tap('保存');
    title('港の書店📚');
    app.tap('戻る');
    title('Catima');
    app.tap('メニュー');
    title('メニュー');
    app.tap('戻る');
    app.tap('＋ カードを追加');
    title('カードを追加');
  });

  test(platform + 'で絞り込みと編集中のタブの選択状態を読み上げに伝える', async () => {
    const app = await boot({value: JSON.stringify(fixture())}, undefined, {}, platform);
    assert.equal(app.selected('すべて'), true);
    assert.equal(app.selected('お気に入り'), false);
    app.tap('お気に入り');
    assert.equal(app.selected('すべて'), false);
    assert.equal(app.selected('お気に入り'), true);
    app.tap('＋ カードを追加');
    assert.equal(app.selected('カード'), true);
    app.tap('残高・期限・グループ');
    assert.equal(app.selected('カード'), false);
    assert.equal(app.selected('残高・期限・グループ'), true);
    app.close();
  });

  test(platform + 'で保存を押している間に最後の文字が届いても一度で登録できる', async () => {
    const db = {};
    const app = await boot(db, undefined, {}, platform);
    app.tap('＋ カードを追加');
    app.type('店名', '図書');
    app.type('会員番号', '00031415');
    app.touch('保存', {
      beforeRelease() {
        app.type('店名', '図書館');
        app.type('会員番号', '000314159');
      },
    });
    assert.equal(app.state().page, 'Detail');
    app.close();
    const again = await boot(db, undefined, {}, platform);
    again.tap('図書館');
    assert.ok(again.labels().includes('000314159'));
    assert.equal(again.state().wallet.cards.length, 1);
    again.close();
  });

  test(platform + 'で会員番号とバーコードの値を続けて入力し、再起動後も区別する', async () => {
    const db = {};
    const app = await boot(db, undefined, {}, platform);
    app.tap('＋ カードを追加');
    app.type('店名', 'Bookshop');
    app.type('会員番号', '0', '00', '0003', '000314159');
    app.type('バーコードの値', 'B', 'BK-', 'BK-000159');
    app.tap('バーコード形式    なし  ›');
    app.tap('QRコード');
    app.tap('保存');
    app.close();
    const again = await boot(db, undefined, {}, platform);
    again.tap('Bookshop');
    assert.ok(again.labels().includes('000314159'));
    again.tap('QRコード を表示');
    const [code] = await decode(Buffer.from(again.image.uri.split(',')[1], 'base64'));
    assert.equal(code.text, 'BK-000159');
    again.close();
  });
}

test('iOS向けの入力欄と読み上げ操作で会員証を保存し、再起動後に提示して削除できる', async () => {
  const db = {};
  const first = await boot(db, undefined, {}, 'ios');
  first.tap('＋ カードを追加');
  first.type('店名', 'Bookshop');
  first.type('会員番号', '000314159');
  first.tap('バーコード形式    なし  ›');
  first.tap('QRコード');
  first.tap('保存');
  first.tap('お気に入りに追加');
  first.close();
  const again = await boot(db, undefined, {}, 'ios');
  again.tap('★ Bookshop');
  again.tap('QRコード を表示');
  const codes = await decode(Buffer.from(again.image.uri.split(',')[1], 'base64'));
  assert.equal(codes[0].text, '000314159');
  again.tap('閉じる');
  again.tap('削除');
  again.tap('削除する');
  assert.ok(again.labels().includes('最初のカードを追加'));
  again.tap('メニュー');
  assert.ok(!again.labels().includes('PDFから読取'));
  assert.ok(!again.labels().includes('パスワード付き'));
  again.close();
});

test('iOSでQRを閉じて削除をタップし、確認画面で確定するまでカードを残す', async () => {
  const db = {value: JSON.stringify(fixture())};
  const app = await boot(db, undefined, {}, 'ios');
  app.touch('★ こもれび書店');
  app.touch('QRコード を表示');
  assert.ok(app.image);
  app.touch('閉じる');
  assert.equal(app.image, undefined);
  const saved = db.value;
  app.touch('削除', {cancel: true});
  assert.equal(app.state().page, 'Detail');
  app.touch('削除');
  assert.equal(app.state().page, 'Delete');
  app.touch('削除する', {cancel: true});
  assert.equal(db.value, saved);
  const remaining = JSON.parse(saved).cards.filter(card => card.store !== 'こもれび書店');
  app.touch('削除する');
  assert.deepEqual(JSON.parse(db.value).cards, remaining);
  app.close();
});

test('最初のカードは案内の見出しとプラスのどちらからでも追加できる', async () => {
  const app = await boot();
  for (const label of ['最初のカードを追加', '＋']) {
    app.tap(label);
    assert.equal(app.state().page, 'Editor');
    app.back();
    assert.equal(app.state().page, 'Home');
  }
});

test('グループ名の入力直後に保存でき、入力エラーがあるタブに戻る', async () => {
  const db = {};
  const app = await boot(db);
  app.tap('＋ カードを追加');
  app.tap('残高・期限・グループ');
  app.type('新しいグループ', '  休日  ');
  app.type('通貨コード', 'bad-code');
  app.tap('保存');
  assert.equal(app.state().options, false);
  assert.deepEqual(app.state().draft.groups, ['休日']);
  app.type('店名', '売店');
  app.type('会員番号', '0011');
  app.tap('保存');
  assert.equal(app.state().options, true);
  assert.equal(db.value, undefined);
  app.type('通貨コード', 'JPY');
  app.type('新しいグループ', '近所');
  app.tap('保存');
  assert.deepEqual(JSON.parse(db.value).cards[0].groups, ['休日', '近所']);
  assert.deepEqual(JSON.parse(db.value).groups, ['休日', '近所']);
});

test('番号の読み取りと検証で無効なバーコードを保存しない', async () => {
  const db = {};
  const a = await boot(db, async action => {
    assert.equal(action, 'scan');
    return {type: 'Scanned', format: 'EAN_13', value: '012'};
  });
  a.tap('スキャン');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(a.state().draft.cardid, '012');
  a.type('店名', 'A');
  a.tap('保存');
  assert.equal(a.state().page, 'Editor');
  assert.match(a.state().notice, /13/);
  assert.equal(db.value, undefined);
  a.type('会員番号', '4006381333931');
  a.tap('保存');
  assert.equal(a.state().page, 'Detail');
});

test('読み取ったCodabarの両端は番号から外し、保存後も元のバーを提示する', async () => {
  const db = {};
  const app = await boot(db, async () => scanned({type: 'CODABAR', data: 'B001234D'}));
  app.tap('スキャン');
  await tick();
  assert.equal(app.state().draft.cardid, '001234');
  assert.equal(app.state().draft.barcodeid, 'B001234D');
  app.type('店名', '図書館');
  app.tap('保存');
  app.tap('CODABAR を表示');
  const codes = await decode(Buffer.from(app.image.uri.split(',')[1], 'base64'));
  assert.ok(codes.some(c => c.text === 'B001234D'));
  assert.equal(JSON.parse(db.value).cards[0].cardid, '001234');
});

test('保存失敗時は書き込まずに編集状態を維持する', async () => {
  const db = {full: true};
  const a = await boot(db);
  a.tap('＋ カードを追加');
  a.type('店名', '試験');
  a.type('会員番号', '0001');
  a.tap('保存');
  assert.equal(a.state().page, 'Editor');
  assert.equal(a.state().draft.cardid, '0001');
  assert.equal(a.errors.length, 1);
  assert.equal(db.value, undefined);
});

test('読み込み失敗時に空の一覧を表示せず再読み込みで復帰できる', async () => {
  const db = {value: 'invalid'};
  const a = await boot(db);
  assert.equal(a.state().page, 'Recovery');
  assert.ok(!a.labels().includes('＋ カードを追加'));
  a.tap('読み直す');
  assert.equal(a.state().page, 'Recovery');
  assert.equal(db.value, 'invalid');
  db.value = JSON.stringify(fixture());
  a.tap('読み直す');
  assert.equal(a.state().page, 'Home');
  assert.equal(a.state().wallet.cards.length, 8);
  a.tap('★ こもれび書店');
  a.tap('お気に入りから外す');
  assert.equal(JSON.parse(db.value).cards[0].starstatus, false);
});

test('並べ替えを再起動後も維持し、検索や絞り込みは初期化する', async () => {
  const db = {value: JSON.stringify(fixture())};
  const a = await boot(db);
  a.tap('並べ替え');
  a.tap('有効期限順');
  a.tap('お気に入り');
  a.type('店名・番号・メモを検索', '書店');
  const b = await boot(db);
  assert.equal(b.state().order, 2);
  assert.equal(b.state().starred, false);
  assert.equal(b.state().query, '');
  assert.deepEqual(JSON.parse(db.value), fixture());
  db.order = 99;
  const c = await boot(db);
  assert.equal(c.state().order, 0);
});

test('見本の取り込みは確認後に確定し、ZIPで再取り込みしても件数と分類が変わらない', async () => {
  const db = {};
  const csv = readFileSync(join(__dirname, 'demo.csv'));
  const app = await boot(db, async action => {
    assert.equal(action, 'import');
    const bytes = db.value ? encodeBackup(JSON.parse(db.value)) : csv;
    return {type: 'Incoming', data: decodeBackup(bytes)};
  });
  app.tap('バックアップから取り込む');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.state().page, 'Preview');
  assert.equal(db.value, undefined);
  app.tap('取り込む');
  const before = db.value;
  const wallet = JSON.parse(before);
  assert.equal(wallet.cards.length, 8);
  assert.equal(wallet.groups.length, 3);
  for (const card of wallet.cards) assert.ok(barcodePng(card).width);
  app.tap('メニュー');
  app.tap('ファイルから取り込む');
  await new Promise(resolve => setImmediate(resolve));
  app.tap('取り込む');
  assert.equal(db.value, before);
  assert.equal(app.state().notice, '追加0件、登録済み8件');
  app.type('店名・番号・メモを検索', '読書 0003');
  app.tap('★ こもれび書店');
  assert.equal(app.state().page, 'Detail');
  assert.equal(app.state().wallet.cards[0].cardid, '000314159');
});

test('本家の日付を再起動後もミリ秒で維持し、編集した日付だけ時刻をリセットする', async () => {
  const csv = Buffer.from('_id,store,cardid,validfrom,expiry\n1,Book,001,1601510400,1618053234\n');
  const data = decodeBackup(csv);
  const db = {};
  const app = await boot(db, async () => ({type: 'Incoming', data}));
  app.tap('バックアップから取り込む');
  await new Promise(resolve => setImmediate(resolve));
  app.tap('取り込む');
  app.close();
  const again = await boot(db);
  again.tap('Book');
  again.tap('編集');
  again.type('店名', 'Library');
  again.tap('保存');
  const load = () => decodeBackup(encodeBackup(JSON.parse(db.value))).cards[0];
  assert.equal(load().validfrom_ms, 1601510400);
  assert.equal(load().expiry_ms, 1618053234);
  again.tap('編集');
  again.tap('残高・期限・グループ');
  again.type('有効開始日', '1970-01-02');
  again.tap('保存');
  assert.equal(load().validfrom, '1970-01-02');
  assert.equal(JSON.parse(db.value).cards[0].validfrom_ms, undefined);
  assert.equal(load().expiry_ms, 1618053234);
});

test('端末への保存と共有で同じ全件を書き出し、キャンセル時には完了を表示しない', async () => {
  const saved = decodeBackup(readFileSync(join(__dirname, 'demo.csv')));
  saved.cards[0].archive = true;
  const db = {value: JSON.stringify(saved)};
  const requests = [];
  const app = await boot(db, async (action, state) => {
    requests.push(action);
    assert.deepEqual(decodeBackup(encodeBackup(state.wallet)), saved);
    return action === 'saveBackup' ? {type: 'Notice', text: '保存しました'} : {type: 'Cancel'};
  });
  app.tap('メニュー');
  app.tap('ZIPを保存');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.state().notice, '保存しました');
  app.tap('ZIPを共有');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, ['saveBackup', 'export']);
  assert.equal(app.state().notice, '');
  assert.deepEqual(JSON.parse(db.value), saved);
});

function fixture() {
  return decodeBackup(readFileSync(join(__dirname, 'demo.csv')));
}

test('保存できない端末でもカードを開いて提示でき、編集失敗時は元のカードを維持する', async () => {
  const wallet = fixture();
  const db = {value: JSON.stringify(wallet), full: true};
  const app = await boot(db);
  app.tap('★ こもれび書店');
  assert.equal(app.state().page, 'Detail');
  assert.deepEqual(app.state().wallet, wallet);
  assert.equal(app.errors.length, 0);
  app.tap('QRコード を表示');
  assert.ok(app.image);
  app.back();
  app.tap('編集');
  app.type('店名', '更新した店名');
  app.tap('保存');
  assert.equal(app.state().page, 'Editor');
  assert.equal(app.state().draft.store, '更新した店名');
  assert.equal(app.errors.length, 1);
  assert.deepEqual(JSON.parse(db.value), wallet);
  db.full = false;
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards[0].store, '更新した店名');
});

test('提示できない形式も取り込み、その他のカードと一緒に編集と再出力ができる', async () => {
  const wallet = fixture();
  wallet.cards[0].barcodetype = 'MAXICODE';
  wallet.cards[1].barcodetype = 'RSS_14';
  wallet.cards[2].barcodetype = 'RSS_EXPANDED';
  wallet.cards[3].barcodeencoding = 'UTF-16BE';
  const db = {};
  const app = await boot(db, async () => ({type: 'Incoming', data: wallet}));
  app.tap('バックアップから取り込む');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(app.labels().some(s => s.includes('4件') && s.includes('提示')));
  app.tap('取り込む');
  assert.deepEqual(JSON.parse(db.value), wallet);
  app.tap('★ こもれび書店');
  assert.ok(!app.labels().includes('MAXICODE を表示'));
  app.tap('編集');
  app.type('メモ', '移行後に追記');
  app.tap('保存');
  const after = decodeBackup(encodeBackup(JSON.parse(db.value)));
  assert.equal(after.cards[0].note, '移行後に追記');
  assert.equal(after.cards[0].barcodetype, 'MAXICODE');
  assert.equal(after.cards[3].barcodeencoding, 'UTF-16BE');
});

test('同じIDの別カードがある保存データは、片方の削除で両方失わないよう書き込みを止める', async () => {
  const wallet = fixture();
  wallet.cards[1].id = wallet.cards[0].id;
  const db = {value: JSON.stringify(wallet)};
  const app = await boot(db);
  assert.ok(app.state().notice.includes('保存を停止'));
  assert.deepEqual(JSON.parse(db.value), wallet);
});

const tick = () => new Promise(resolve => setImmediate(resolve));

test('PDFの候補から選んだ番号だけを使い、読み込みを中止しても入力途中の内容が残る', async () => {
  const db = {};
  const perform = async () => ({
    type: 'Candidates',
    entries: [
      {page: 1, format: 'QR_CODE', value: '111'},
      {page: 2, format: 'CODE_128', value: '00022'},
    ],
  });
  const app = await boot(db, perform, {pdf: true});
  app.tap('メニュー');
  app.tap('PDFから読取');
  await tick();
  app.tap('2ページ / CODE 128\n00022');
  assert.equal(app.state().draft.cardid, '00022');
  assert.equal(app.state().draft.barcodetype, 'CODE_128');
  app.type('店名', '書店');
  app.tap('PDFから読取');
  await tick();
  app.back();
  assert.equal(app.state().page, 'Editor');
  assert.equal(app.state().draft.store, '書店');
  app.tap('画像から読取');
  await tick();
  app.tap('1ページ / QRコード\n111');
  assert.equal(app.state().draft.cardid, '00022');
  assert.equal(app.state().draft.barcodeid, '111');
  assert.equal(db.value, undefined);
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards.length, 1);
});

test('選んだ写真から番号を読んでも、別のカードにせず下書きに反映する', async () => {
  const photo = makePhoto('QR123');
  const app = await boot({}, async (effect, state, read) => {
    if (effect === 'photoFile') return photo;
    assert.equal(effect, 'scanPhoto');
    assert.deepEqual(read(state.draft.photos.front), photo.images.get(photo.key));
    return {type: 'Scanned', format: 'QR_CODE', value: 'QR123'};
  });
  app.tap('＋ カードを追加');
  app.type('店名', '映画館');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  app.tap('閉じる');
  app.tap('この写真からコードを読み取る');
  await tick();
  assert.equal(app.state().page, 'Editor');
  const {draft} = app.state();
  assert.equal(draft.store, '映画館');
  assert.equal(draft.cardid, 'QR123');
  assert.equal(draft.photos.front, photo.key);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で取り込み直後に通知が消えても会員番号を最後まで検索できる', async () => {
    const app = await boot({}, async () => ({type: 'Incoming', data: fixture()}), {}, platform);
    app.tap('バックアップから取り込む');
    await tick();
    app.tap('取り込む');
    assert.ok(app.labels().includes('8件のカードを追加しました'));
    app.type('店名・番号・メモを検索', '0', '0003', '000314159');
    assert.equal(app.state().query, '000314159');
    assert.equal(app.state().notice, '');
    assert.ok(app.labels().includes('1件  クリア'));
    app.tap('★ こもれび書店');
    assert.equal(app.state().page, 'Detail');
  });

  test(platform + 'で回転中も同じ欄に検索語を入力できる', async () => {
    const db = {value: JSON.stringify(fixture())};
    const app = await boot(db, undefined, {}, platform);
    const search = '店名・番号・メモを検索';
    const first = app.field(search);
    const card = '★ こもれび書店';
    assert.equal(app.cardColumns(card), 2);
    app.type(search, 'こも');
    for (const wide of [true, false]) {
      db.wide = wide;
      app.refresh();
      assert.equal(app.field(search).handle === first.handle, true);
      assert.equal(app.cardColumns(card), 1);
      app.type(search, wide ? 'こもれ' : 'こもれび');
    }
    assert.equal(app.state().query, 'こもれび');
    assert.ok(app.labels().includes('1件  クリア'));
    assert.equal(first.props.returnKeyType, 'search');
    assert.equal(first.props.submitBehavior, 'blurAndSubmit');
    assert.equal(first.props.disableFullscreenUI, platform === 'android' ? true : undefined);
    app.tap('1件  クリア');
    assert.equal(app.state().query, '');
    assert.ok(app.labels().includes('8件'));
    assert.equal(app.cardColumns(card), 2);
  });

  test(platform + 'で文字を拡大しても検索欄を保ち、検索中は会員証の一覧を広げる', async () => {
    const db = {value: JSON.stringify(fixture())};
    const app = await boot(db, undefined, {}, platform);
    const search = '店名・番号・メモを検索';
    const input = app.field(search).handle;
    app.type(search, 'こも');
    db.largeText = true;
    app.refresh();
    assert.equal(app.state().large_text, true);
    assert.equal(app.field(search).handle === input, true);
    assert.equal(app.scrollAreas(), 1);
    for (const name of ['並べ替え', 'メニュー', '保管']) assert.equal(app.buttonProps(name).flex, 1);
    db.searchOnly = true;
    app.refresh();
    assert.equal(app.field(search).handle === input, true);
    assert.equal(app.state().query, 'こも');
    for (const label of ['並べ替え', 'メニュー', '＋ カードを追加']) assert.ok(!app.labels().includes(label));
    app.type(search, '000314');
    assert.ok(app.labels().includes('★ こもれび書店'));
    db.searchOnly = false;
    app.refresh();
    assert.equal(app.field(search).handle === input, true);
    assert.equal(app.state().query, '000314');
    assert.ok(app.labels().includes('＋ カードを追加'));
    app.tap('★ こもれび書店');
    assert.ok(app.labels().includes('000314159'));
    app.back();
    db.largeText = false;
    app.refresh();
    assert.equal(app.state().large_text, false);
    assert.equal(app.state().query, '000314');
  });

  test(platform + 'の横画面で入力中は検索欄と結果を残し、入力後に操作を戻す', async () => {
    const db = {value: JSON.stringify(fixture()), wide: true};
    const app = await boot(db, undefined, {}, platform);
    const search = '店名・番号・メモを検索';
    const handle = app.field(search).handle;
    app.type(search, 'こも');
    db.searchOnly = true;
    app.refresh();
    assert.equal(app.field(search).handle === handle, true);
    assert.equal(app.state().query, 'こも');
    assert.equal(app.scrollAreas(), 1);
    for (const label of ['並べ替え', 'メニュー', '＋ カードを追加']) assert.ok(!app.labels().includes(label));
    app.type(search, '該当なし');
    assert.ok(app.labels().includes('0件  クリア'));
    app.tap('0件  クリア');
    app.type(search, '000314');
    assert.ok(app.labels().includes('★ こもれび書店'));
    db.searchOnly = false;
    app.refresh();
    assert.equal(app.field(search).handle === handle, true);
    assert.equal(app.scrollAreas(), 2);
    assert.ok(app.labels().includes('＋ カードを追加'));
    assert.equal(app.state().query, '000314');
    db.searchOnly = true;
    app.refresh();
    app.tap('★ こもれび書店');
    assert.equal(app.state().page, 'Detail');
    assert.ok(app.labels().includes('000314159'));
  });

  test(platform + 'で横向きの検索中だけ上下の余白を減らし、入力先とタップ領域を保つ', async () => {
    const db = {value: JSON.stringify(fixture()), wide: true};
    const app = await boot(db, undefined, {}, platform);
    const search = '店名・番号・メモを検索';
    const field = app.field(search).handle;
    assert.equal(app.pageProps().padding, 14);
    app.type(search, 'こも');
    db.searchOnly = true;
    app.refresh();
    assert.equal(app.pageProps().paddingHorizontal, 14);
    assert.equal(app.pageProps().paddingVertical, 7);
    const card = app.buttonProps('★ こもれび書店');
    assert.equal(card.paddingHorizontal, 10);
    assert.equal(card.paddingVertical, 4);
    assert.equal(card.minHeight, 48);
    assert.equal(app.field(search).handle, field);
    db.searchOnly = false;
    app.refresh();
    assert.equal(app.field(search).handle, field);
    assert.equal(app.pageProps().padding, 14);
    assert.ok(app.pageProps().paddingVertical == null);
    assert.equal(app.state().query, 'こも');
  });

  test(platform + 'で同じ名前から始まる会員証を支店名で選べる', async () => {
    const prefix = 'あおば書店📚'.repeat(7);
    const cards = ['東京駅', '大阪駅'].map((station, i) => ({
      ...fixture().cards[0], id: i + 1, groups: [], starstatus: false,
      store: prefix + station, cardid: '00012345' + i,
    }));
    const db = {value: JSON.stringify({cards, groups: []})};
    const app = await boot(db, undefined, {}, platform);
    for (const {store} of cards) {
      const name = app.buttonText(store);
      assert.ok(name.children[0].props.text.includes('…'));
      assert.ok(name.children[0].props.text.endsWith(store.slice(-3)));
    }
    db.wide = db.searchOnly = true;
    app.refresh();
    app.type('店名・番号・メモを検索', '書店');
    for (const {store, cardid} of cards) {
      const name = app.buttonText(store);
      assert.equal(name.props.numberOfLines, 1);
      assert.equal(name.props.ellipsizeMode, 'middle');
      assert.equal(name.children[0].props.text, store);
      app.tap(store);
      assert.ok(app.labels().includes(cardid));
      app.back();
    }
    assert.equal(app.state().query, '書店');
  });

  test(platform + 'で検索中に次のページの会員証を開き、入力後も同じページに戻る', async () => {
    const card = fixture().cards[0];
    const cards = Array.from({length: 25}, (_, i) => ({
      ...card, id: i + 1, store: '支店' + (10 + i), starstatus: false, groups: [],
    }));
    const db = {value: JSON.stringify({cards, groups: []}), wide: true, searchOnly: true};
    const app = await boot(db, undefined, {}, platform);
    app.type('店名・番号・メモを検索', '支店');
    assert.ok(app.labels().includes('25件  クリア'));
    app.tap('次へ');
    const name = app.labels().find(label => label.startsWith('支店'));
    assert.ok(name);
    app.tap(name);
    assert.equal(app.state().page, 'Detail');
    db.searchOnly = false;
    app.refresh();
    app.back();
    assert.ok(app.labels().includes(name));
    assert.ok(app.labels().includes('前へ'));
    assert.equal(app.state().query, '支店');
  });

  test(platform + 'の横画面で操作欄と一覧を別々にスクロールでき、回転後も検索を維持する', async () => {
    const db = {value: JSON.stringify(fixture())};
    const app = await boot(db, undefined, {}, platform);
    assert.equal(app.scrollAreas(), 1);
    app.type('店名・番号・メモを検索', 'こもれび');
    db.wide = true;
    app.refresh();
    assert.equal(app.scrollAreas(), 2);
    assert.equal(app.state().query, 'こもれび');
    assert.ok(app.labels().includes('1件  クリア'));
    app.tap('★ こもれび書店');
    assert.equal(app.state().page, 'Detail');
    app.back();
    db.wide = false;
    app.refresh();
    assert.equal(app.scrollAreas(), 1);
    assert.equal(app.state().query, 'こもれび');
    app.tap('1件  クリア');
    assert.ok(app.labels().includes('8件'));
  });
}

test('表示テーマを切り替えても編集中の値と提示するコードが変わらない', async () => {
  const db = {};
  const app = await boot(db);
  const light = app.background();
  app.tap('＋ カードを追加');
  app.type('店名', '書店');
  assert.ok(app.labels().includes('✓ 青緑'));
  db.dark = true;
  app.refresh();
  assert.equal(app.state().draft.store, '書店');
  assert.notEqual(app.background(), light);
  app.tap('青');
  app.type('会員番号', '000123');
  app.tap('バーコード形式    なし  ›');
  app.tap('QRコード');
  app.tap('保存');
  app.tap('QRコード を表示');
  const code = app.image.uri;
  db.dark = false;
  app.refresh();
  assert.equal(app.image.uri, code);
  assert.equal(app.background(), light);
});

test('番号のないカードを飛ばした件数は取り込み確定前に伝える', async () => {
  const db = {};
  const app = await boot(db, async () => ({type: 'Incoming', data: fixture(), skipped: 2}));
  app.tap('バックアップから取り込む');
  await tick();
  assert.ok(app.labels().some(s => s.includes('番号がない2件')));
  assert.equal(db.value, undefined);
  app.back();
  assert.equal(app.state().page, 'Home');
  assert.equal(db.value, undefined);
});

test('パスワード入力の中止や未対応の環境で通常ZIPに切り替えない', async () => {
  const db = {value: JSON.stringify(fixture())};
  const standard = await boot(db);
  standard.tap('メニュー');
  assert.ok(!standard.labels().includes('パスワード付き'));
  const results = [];
  const native = await boot(
    db,
    async (_, state, readImage) => {
      results.push(await exportBackup(state, readImage, {protectAsync: async () => null}));
      return {type: 'Cancel'};
    },
    {zip_password: true},
  );
  native.tap('メニュー');
  native.tap('パスワード付き');
  for (const action of ['ZIPを保存', 'ZIPを共有']) {
    native.tap(action);
    await tick();
    assert.equal(native.state().notice, '');
  }
  assert.deepEqual(results, [null, null]);
  await assert.rejects(() => exportBackup(native.state(), undefined, null));
  native.tap('通常');
  native.tap('ZIPを保存');
  await tick();
  assert.deepEqual(decodeBackup(results[2]), fixture());
});

function makePhoto(text) {
  const {uri} = barcodePng({barcodetype: 'QR_CODE', cardid: text});
  const bytes = Uint8Array.from(Buffer.from(uri.split(',')[1], 'base64'));
  const key = photoKey(bytes);
  return {type: 'Photo', key, images: new Map([[key, bytes]])};
}

test('写真を一時表示し、保存失敗後の再試行と再起動の後も画像付きで書き出せる', async () => {
  const photo = makePhoto('BACK');
  const db = {};
  const app = await boot(db, async effect => {
    assert.equal(effect, 'photoFile');
    return photo;
  });
  app.tap('＋ カードを追加');
  app.type('店名', '書店');
  app.type('会員番号', '001');
  app.tap('写真・アイコン');
  app.tap('裏面');
  app.tap('写真を選ぶ');
  await tick();
  assert.equal(app.state().page, 'PhotoDraft');
  assert.equal(app.image.photo, true);
  assert.ok(app.image.uri.startsWith('data:image/png;base64,'));
  const uri = app.image.uri;
  assert.equal(db.value, undefined);
  app.tap('閉じる');
  assert.equal(app.preview.accessibilityLabel, '裏面のプレビュー');
  assert.equal(app.preview.source[0].uri, uri);
  app.tap('編集に戻る');
  assert.equal(app.preview, undefined);
  db.full = true;
  app.tap('保存');
  assert.equal(app.state().page, 'Editor');
  assert.equal(db.images, undefined);
  db.full = false;
  app.tap('保存');
  assert.deepEqual(JSON.parse(db.value).cards[0].photos, {back: photo.key});
  assert.ok(!db.value.includes('base64'));
  let exported;
  const after = await boot(db, async (effect, state, readImage) => {
    exported = encodeBackup(state.wallet, readImage);
    return {type: 'Cancel'};
  });
  after.tap('書店');
  after.tap('裏面');
  assert.equal(after.image.uri, uri);
  after.back();
  assert.equal(after.state().page, 'Detail');
  after.back();
  after.tap('メニュー');
  after.tap('ZIPを保存');
  await tick();
  const images = new Map();
  assert.deepEqual(decodeBackup(exported, images), JSON.parse(db.value));
  assert.deepEqual(images, photo.images);
});

test('写真の違う同名カードを両方残し、同じZIPの取り込みでは増やさない', async () => {
  const first = makePhoto('FRONT');
  const second = makePhoto('REPLACED');
  const wallet = fixture();
  const db = {};
  let selected = first;
  const app = await boot(db, async () => {
    wallet.cards[0].photos = {front: selected.key};
    return {type: 'Incoming', data: wallet, images: selected.images};
  });
  app.tap('バックアップから取り込む');
  await tick();
  assert.ok(app.labels().includes('写真・アイコン1枚'));
  assert.equal(db.images, undefined);
  app.tap('取り込む');
  for (selected of [second, second, first]) {
    app.tap('メニュー');
    app.tap('ファイルから取り込む');
    await tick();
    app.tap('取り込む');
    assert.equal(app.state().wallet.cards.length, 9);
  }
  const cards = JSON.parse(db.value).cards.filter(c => c.photos);
  assert.deepEqual(
    cards.map(c => c.photos.front),
    [first.key, second.key],
  );
  assert.notEqual(cards[0].id, cards[1].id);
});

test('再取り込みで消失した写真だけを復旧でき、確認前の中止や容量不足では変更しない', async () => {
  const photo = makePhoto('SAME');
  const wallet = fixture();
  wallet.cards[0].photos = {front: photo.key};
  const db = {};
  const app = await boot(db, async () => ({type: 'Incoming', data: wallet, images: photo.images}));
  app.tap('バックアップから取り込む');
  await tick();
  app.tap('取り込む');
  const first = db.value;
  db.images.clear();
  app.tap('メニュー');
  app.tap('ファイルから取り込む');
  await tick();
  app.back();
  assert.equal(db.images.size, 0);
  app.tap('ファイルから取り込む');
  await tick();
  db.full = true;
  app.tap('取り込む');
  assert.equal(app.state().page, 'Preview');
  assert.equal(db.images.size, 0);
  db.full = false;
  app.tap('取り込む');
  assert.equal(app.state().page, 'Home');
  assert.equal(db.value, first);
  assert.deepEqual(db.images, photo.images);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で編集中の面だけを読み込み、拡大と切り替えで写真を取り違えない', async () => {
    const front = makePhoto('FRONT');
    const back = makePhoto('BACK');
    const wallet = fixture();
    wallet.cards[0].photos = {front: front.key, back: back.key};
    const reads = [];
    const images = {get(key) {
      reads.push(key);
      return front.images.get(key) ?? back.images.get(key);
    }};
    const db = {value: JSON.stringify(wallet), images};
    const app = await boot(db, undefined, {}, platform);
    app.tap('★ こもれび書店');
    app.tap('編集');
    assert.deepEqual(reads, []);
    app.tap('写真・アイコン');
    const preview = app.preview;
    assert.deepEqual(reads, [front.key]);
    assert.equal(preview.accessibilityLabel, '表面のプレビュー');
    assert.equal(preview.accessibilityRole, 'image');
    assert.equal(app.image, undefined);
    app.tap('表面を表示');
    assert.equal(app.image.uri, preview.source[0].uri);
    assert.equal(app.preview, undefined);
    app.tap('閉じる');
    assert.deepEqual(reads, [front.key]);
    app.tap('裏面');
    assert.deepEqual(reads, [front.key, back.key]);
    assert.equal(app.preview.accessibilityLabel, '裏面のプレビュー');
    assert.notEqual(app.preview.source[0].uri, preview.source[0].uri);
    app.tap('アイコン');
    assert.equal(app.preview, undefined);
    app.tap('表面');
    assert.equal(app.preview.source[0].uri, preview.source[0].uri);
    assert.deepEqual(reads, [front.key, back.key, front.key]);
    app.tap('この写真を外す');
    assert.equal(app.preview, undefined);
    assert.deepEqual(JSON.parse(db.value).cards[0].photos, wallet.cards[0].photos);
  });
}

test('写真が見つからなくても、別の面の確認と写真の付け直しができる', async () => {
  const photo = makePhoto('FRONT');
  const wallet = fixture();
  wallet.cards[0].photos = {front: photo.key};
  const db = {value: JSON.stringify(wallet), images: new Map()};
  const app = await boot(db, async () => photo);
  app.tap('★ こもれび書店');
  app.tap('編集');
  app.tap('写真・アイコン');
  assert.equal(app.preview, undefined);
  app.tap('表面を表示');
  assert.ok(app.labels().includes('写真を読み込めませんでした。'));
  app.tap('裏面');
  assert.equal(app.preview, undefined);
  app.tap('表面');
  app.tap('写真を選ぶ');
  await tick();
  assert.equal(app.state().page, 'PhotoDraft');
  const uri = app.image.uri;
  app.tap('閉じる');
  assert.equal(app.preview.source[0].uri, uri);
});

test('同じ写真を選び直すと、カード内容も最終使用日時も同じまま消失した画像を復旧できる', async t => {
  t.mock.timers.enable({apis: ['Date'], now: 1800000000000});
  const photo = makePhoto('RECOVERY');
  const wallet = fixture();
  wallet.cards[0].photos = {front: photo.key};
  const db = {value: JSON.stringify(wallet), images: new Map()};
  const app = await boot(db, async () => photo);
  app.tap('★ こもれび書店');
  const saved = db.value;
  app.tap('編集');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  app.tap('閉じる');
  app.tap('編集に戻る');
  assert.equal(db.images.size, 0);
  db.full = true;
  app.tap('保存');
  assert.equal(app.state().page, 'Editor');
  assert.equal(db.images.size, 0);
  db.full = false;
  app.tap('保存');
  assert.equal(app.state().page, 'Detail');
  assert.equal(db.value, saved);
  assert.deepEqual(db.images, photo.images);
  app.close();
  const restored = await boot(db);
  restored.tap('★ こもれび書店');
  restored.tap('表面');
  assert.equal(restored.image.photo, true);
});

test('写真を外した下書きはカードを保存するまで反映しない', async () => {
  const photo = makePhoto('FRONT');
  const wallet = fixture();
  wallet.cards[0].photos = {front: photo.key};
  const db = {value: JSON.stringify(wallet), images: photo.images};
  const app = await boot(db);
  app.tap('★ こもれび書店');
  app.tap('編集');
  app.tap('写真・アイコン');
  app.tap('この写真を外す');
  app.back();
  assert.deepEqual(JSON.parse(db.value).cards[0].photos, {front: photo.key});
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards[0].photos, undefined);
});

test('画像選択中に画面が閉じた場合、遅れて届いた結果で元の画面を変更しない', async () => {
  let send;
  const db = {};
  const app = await boot(
    db,
    () =>
      new Promise(resolve => {
        send = resolve;
      }),
  );
  app.tap('＋ カードを追加');
  app.tap('写真・アイコン');
  app.tap('撮影する');
  await tick();
  app.close();
  send(makePhoto('LATE'));
  await tick();
  assert.equal(app.state().page, 'Photos');
  assert.equal(app.image, undefined);
  assert.equal(db.value, undefined);
});

test('変更のあるカードだけ破棄を確認し、編集中の写真を維持する', async () => {
  const db = {};
  const app = await boot(db, async () => makePhoto('draft'));
  app.tap('＋ カードを追加');
  app.back();
  assert.equal(app.state().page, 'Home');
  app.tap('＋ カードを追加');
  app.tap('写真・アイコン');
  app.tap('撮影する');
  await tick();
  app.back();
  app.back();
  app.tap('戻る');
  assert.equal(app.state().page, 'Discard');
  app.tap('編集を続ける');
  app.tap('写真・アイコン');
  app.tap('表面を表示');
  assert.ok(app.image.photo);
  app.back();
  app.back();
  app.back();
  app.tap('破棄する');
  assert.equal(app.state().page, 'Home');
  assert.ok(!app.state().draft.photos);
  assert.equal(db.value, undefined);
});

test('編集途中に共有リンクを読み取っても、キャンセル・取り込み後に下書きに戻る', async () => {
  const db = {};
  const app = await boot(db, async () => ({type: 'Incoming', data: fixture()}));
  app.tap('＋ カードを追加');
  app.type('店名', '入力途中');
  for (const action of ['戻る', '取り込む']) {
    app.tap('スキャン');
    await tick();
    app.tap(action);
    assert.equal(app.state().page, 'Editor');
    assert.equal(app.state().draft.store, '入力途中');
  }
  assert.equal(app.state().wallet.cards.length, 8);
  app.back();
  app.back();
  app.type('会員番号', '002');
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards.length, 9);
  app.tap('編集');
  app.type('メモ', 'メモ');
  app.back();
  app.tap('破棄する');
  assert.equal(app.state().page, 'Detail');
  assert.equal(JSON.parse(db.value).cards[8].note, '');
});

test('カード共有用QRは選んだ項目だけを含み、店頭提示に戻ると会員番号になる', async () => {
  const data = fixture();
  data.cards[0].balancetype = 'JPY';
  const db = {value: JSON.stringify(data)};
  let link;
  const app = await boot(db, async (effect, state) => {
    assert.equal(effect, 'share');
    link = shareUrl(state.wallet.cards[0], state);
    return {type: 'Cancel'};
  });
  async function value() {
    const result = await decode(Buffer.from(app.image.uri.split(',')[1], 'base64'));
    assert.equal(result.length, 1);
    return result[0].text;
  }
  app.tap('★ こもれび書店');
  app.tap('共有');
  app.tap('QRコードで渡す');
  assert.ok(app.image.share);
  const basic = await value();
  assert.doesNotMatch(basic, /balance|lastused|starstatus/);
  assert.equal(parseShareUrl(basic).note, '');
  assert.equal(parseShareUrl(basic).cardid, '000314159');
  app.tap('閉じる');
  app.tap('メモを含める');
  app.tap('残高を含める');
  app.tap('共有リンクを送る');
  await tick();
  app.tap('QRコードで渡す');
  assert.equal(await value(), link);
  const {
    data: {
      cards: [card],
    },
  } = scanned({type: 'QR_CODE', data: link});
  assert.equal(card.note, data.cards[0].note);
  assert.equal(card.balance, '1280');
  assert.equal(card.balancetype, 'JPY');
  assert.equal(card.starstatus, false);
  assert.deepEqual(card.groups, []);
  app.back();
  app.back();
  app.tap('共有');
  assert.ok(app.labels().includes('メモを含める'));
  assert.ok(app.labels().includes('残高を含める'));
  app.back();
  app.tap('QRコード を表示');
  assert.equal(await value(), '000314159');
});

test('共有内容が長すぎるときは選択を保ち、メモを外して再試行できる', async () => {
  const data = fixture();
  data.cards[0].note = '長いメモ'.repeat(200);
  const app = await boot({value: JSON.stringify(data)});
  app.tap('★ こもれび書店');
  app.tap('共有');
  app.tap('メモを含める');
  app.tap('QRコードで渡す');
  assert.equal(app.state().page, 'Share');
  assert.match(app.state().notice, /収まりません/);
  app.tap('✓ メモを含める');
  app.tap('QRコードで渡す');
  assert.ok(app.image.share);
});

test('Androidの共有では確認後だけ保存し、直前まで入力していた下書きを維持する', async () => {
  const db = {};
  const app = await boot(db);
  const [first, second] = fixture().cards;
  app.tap('＋ カードを追加');
  app.type('店名', '入力途中');
  app.share(shareUrl(first, {share_note: true, share_balance: true}));
  assert.equal(app.state().page, 'Preview');
  assert.ok(app.labels().includes(first.cardid));
  assert.ok(app.labels().includes(first.note));
  assert.ok(app.labels().includes('1280 pt'));
  app.share(shareUrl(second));
  assert.equal(app.errors.length, 1);
  assert.equal(app.state().incoming.cards[0].store, first.store);
  app.back();
  assert.equal(app.state().draft.store, '入力途中');
  assert.equal(db.value, undefined);
  app.type('会員番号', '001');
  app.share(shareUrl(second));
  app.tap('取り込む');
  assert.equal(app.state().page, 'Editor');
  assert.equal(app.state().draft.cardid, '001');
  assert.equal(JSON.parse(db.value).cards[0].store, second.store);
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards[1].store, '入力途中');
});

test('読み込みに失敗した状態で共有を受けても既存の保存内容を上書きしない', async () => {
  const db = {value: 'invalid'};
  const app = await boot(db);
  app.share(shareUrl(fixture().cards[0]));
  assert.equal(app.state().page, 'Recovery');
  assert.equal(db.value, 'invalid');
});

test('一覧の戻る操作は検索、絞り込みの順で解除する', async () => {
  const app = await boot({value: JSON.stringify(fixture())});
  app.tap('お気に入り');
  app.type('店名・番号・メモを検索', '書店');
  assert.equal(app.back(), true);
  assert.equal(app.state().query, '');
  assert.equal(app.state().starred, true);
  assert.equal(app.back(), true);
  assert.equal(app.state().starred, false);
  assert.equal(app.back(), false);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で英字入り会員番号とバーコードを区切りなしで検索し、元の値を保持する', async () => {
    const wallet = fixture();
    const card = wallet.cards[0];
    card.cardid = 'Ab-000 123';
    card.barcodeid = 'Z9-625-44';
    const db = {value: JSON.stringify(wallet)};
    const app = await boot(db, undefined, {}, platform);
    const before = app.snapshots();
    for (const text of ['ab000123', 'ａｂー０００１２３', 'Z962544', 'Z9–625―44']) {
      app.type('店名・番号・メモを検索', text);
      assert.ok(app.labels().includes('★ ' + card.store), text);
    }
    app.type('店名・番号・メモを検索', 'ab00123');
    assert.ok(!app.labels().includes('★ ' + card.store));
    assert.equal(app.snapshots(), before);
    assert.deepEqual(JSON.parse(db.value), wallet);
    app.type('店名・番号・メモを検索', 'z962544');
    app.tap('★ ' + card.store);
    assert.ok(app.labels().includes(card.cardid));
    app.tap('QRコード を表示');
    const [code] = await decode(Buffer.from(app.image.uri.split(',')[1], 'base64'));
    assert.equal(code.text, card.barcodeid);
    app.close();
  });

  test(platform + 'で半角カナと分離した濁点を検索でき、元のカードを保つ', async () => {
    const wallet = fixture();
    const card = wallet.cards[0];
    card.store = 'ﾍﾞｰｶﾘｰ';
    card.note = 'は\u309aんの予約 き゛ふと ふ゜りん';
    card.groups = ['ｸﾞﾙｰﾌﾟ'];
    wallet.groups.push(...card.groups);
    const db = {value: JSON.stringify(wallet)};
    const app = await boot(db, undefined, {}, platform);
    const found = text => {
      app.type('店名・番号・メモを検索', text);
      return app.labels().includes('★ ' + card.store);
    };
    const before = app.snapshots();
    assert.ok(!found('は'));
    assert.ok(found('べーかりー ｸﾞﾙｰﾌﾟ パン'));
    assert.ok(found('ヘ\u3099ーカリー ぐるーぷ ﾊﾟﾝ'));
    assert.ok(found('へ゛ーかりー く゛るーふ゜ は゜ん'));
    assert.ok(found('ギフト ﾌﾟﾘﾝ'));
    assert.ok(!found('き'));
    assert.ok(found('ふ'));
    assert.ok(!found('ふりん'));
    assert.ok(!found('へーかりー'));
    assert.ok(!found('ばん'));
    assert.equal(app.snapshots(), before);
    assert.deepEqual(JSON.parse(db.value), wallet);
    app.close();
  });
}

test('メモの表記を揃えて連続検索し、編集後は新しい内容だけを検索する', async () => {
  const wallet = fixture();
  wallet.cards[0].note = 'メモ'.repeat(500) + 'カタカナ ＡＢＣ';
  const db = {value: JSON.stringify(wallet)};
  let app = await boot(db);
  const search = text => app.type('店名・番号・メモを検索', text);
  const title = '★ こもれび書店';
  search('見つからない');
  assert.ok(!app.labels().includes(title));
  search('かたか');
  search('かたかな abc');
  assert.ok(app.labels().includes(title));
  assert.ok(!('notes' in app.state()));
  app.tap(title);
  app.tap('編集');
  app.type('メモ', 'ブルー ＸＹＺ');
  app.tap('保存');
  app.tap('戻る');
  search('かたかな');
  assert.ok(!app.labels().includes(title));
  search('ぶるー xyz');
  assert.ok(app.labels().includes(title));
  app.close();
  app = await boot(db);
  search('ぶるー');
  assert.ok(app.labels().includes(title));
  assert.equal(app.state().wallet.cards[0].note, 'ブルー ＸＹＺ');
});

test('長い店名も一覧の高さを抑え、検索と詳細には全文を使う', async () => {
  const wallet = fixture();
  const title = 'あ'.repeat(1200) + '末尾';
  wallet.cards[0].store = title;
  const app = await boot({value: JSON.stringify(wallet)});
  app.type('店名・番号・メモを検索', '末尾');
  const tile = '★ ' + 'あ'.repeat(48) + '…' + 'あ'.repeat(46) + '末尾';
  assert.ok(app.labels().includes(tile));
  assert.ok(app.labels().includes('★ ' + 'あ'.repeat(16) + '…' + 'あ'.repeat(14) + '末尾'));
  assert.ok(!app.labels().includes(title));
  app.tap(tile);
  assert.ok(app.labels().includes(title));
});

test('大量のカードはページ単位で表示し、一覧の外にあるカードも検索する', async () => {
  const card = fixture().cards[0];
  const cards = Array.from({length: 1000}, (_, index) => ({
    ...card,
    store: '見本' + String(index + 1).padStart(4, '0'),
    id: index + 1,
    groups: [],
    starstatus: false,
  }));
  const db = {value: JSON.stringify({cards, groups: []})};
  const app = await boot(db);
  const titles = () => app.labels().filter(s => /^見本/.test(s));
  assert.ok(app.labels().includes('1000件'));
  assert.ok(new Set(titles()).size <= 32);
  app.tap('次へ');
  const first = titles()[0];
  assert.notEqual(first, '見本0001');
  app.tap(first);
  app.back();
  assert.equal(titles()[0], first);
  const before = app.snapshots();
  for (const text of ['見', '見本', '見本1', '見本10', '見本100', '見本1000']) {
    app.type('店名・番号・メモを検索', text);
  }
  assert.equal(app.snapshots(), before, '検索中は全カードをJavaScriptに渡さない');
  assert.deepEqual([...new Set(titles())], ['見本1000']);
  app.tap('見本1000');
  assert.equal(app.state().query, '見本1000');
  app.tap('編集');
  app.type('メモ', '保存テスト');
  db.full = true;
  app.tap('保存');
  assert.equal(app.state().draft.note, '保存テスト');
  db.full = false;
  app.tap('保存');
  app.back();
  app.back();
  assert.equal(titles()[0], '見本0001');
  assert.equal(JSON.parse(db.value).cards[999].note, '保存テスト');
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で空行があるメモを取り込み、編集して再起動後にバックアップから復元する', async () => {
    const original = '貸出用📚\n\n金曜に返却';
    const updated = original + '\n予約あり';
    const data = decodeBackup(Buffer.from('_id,store,cardid,note\n1,Library,000314159,"' + original + '"\n'));
    const db = {};
    const app = await boot(db, async () => ({type: 'Incoming', data}), {}, platform);
    app.tap('バックアップから取り込む');
    await new Promise(resolve => setImmediate(resolve));
    app.tap('取り込む');
    app.tap('Library');
    assert.ok(app.labels().includes(original));
    assert.deepEqual(app.selectableText(), [original]);
    app.tap('編集');
    app.type('メモ', original + '\n', updated);
    assert.equal(app.state().draft.note, updated);
    assert.equal(JSON.parse(db.value).cards[0].note, original);
    app.tap('保存');
    app.close();
    const again = await boot(db, undefined, {}, platform);
    again.type('店名・番号・メモを検索', '予約あり');
    again.tap('Library');
    assert.ok(again.labels().includes(updated));
    assert.deepEqual(again.selectableText(), [updated]);
    const restored = decodeBackup(encodeBackup(JSON.parse(db.value)));
    assert.equal(restored.cards[0].note, updated);
    assert.equal(restored.cards[0].cardid, '000314159');
    again.close();
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'で決定キーを使い会員番号と2つの日付を入力し、グループを追加する', async () => {
    const db = {};
    const app = await boot(db, undefined, {pdf: true}, platform);
    app.tap('最初のカードを追加');
    app.type('店名', '図書館');
    assert.equal(app.enter('店名'), '会員番号');
    app.type('会員番号', '000314159');
    assert.equal(app.enter('会員番号'), 'バーコードの値');
    assert.equal(app.enter('バーコードの値'), 'メモ');
    app.type('メモ', '貸出用');
    app.tap('残高・期限・グループ');
    assert.equal(app.state().draft.balance, '');
    app.type('残高', '28');
    assert.equal(app.enter('残高'), '通貨コード');
    app.type('通貨コード', 'JPY');
    assert.equal(app.enter('通貨コード'), '有効開始日');
    app.type('有効開始日', '2028-02-29');
    assert.equal(app.enter('有効開始日'), '有効期限');
    app.type('有効期限', '2029-02-28');
    assert.equal(app.enter('有効期限'), '新しいグループ');
    app.type('新しいグループ', ' 仕事 ');
    assert.equal(app.enter('新しいグループ'), undefined);
    assert.deepEqual(app.state().draft.groups, ['仕事']);
    assert.equal(db.value, undefined);
    app.tap('保存');
    const card = JSON.parse(db.value).cards[0];
    assert.equal(card.store, '図書館');
    assert.equal(card.cardid, '000314159');
    assert.equal(card.note, '貸出用');
    assert.equal(card.balance, '28');
    assert.equal(card.balancetype, 'JPY');
    assert.equal(card.validfrom, '2028-02-29');
    assert.equal(card.expiry, '2029-02-28');
    assert.deepEqual(card.groups, ['仕事']);
    app.tap('編集');
    assert.equal(app.state().draft.balance, '28');
    app.back();
    assert.equal(app.state().page, 'Detail');
    app.close();
  });
}

for (const platform of ['android', 'ios']) {
  test(platform + 'の画面再作成で確定前の会員番号、写真と入力内容を引き継ぐ', async () => {
    const db = {};
    const photo = makePhoto('DRAFT');
    const launch = prior => boot(db, async () => photo, {}, platform, prior?.close());
    const first = await launch();
    first.tap('＋ カードを追加');
    first.type('店名', '駅の書店');
    first.type('会員番号', '0', '001', '0001213');
    const second = await launch(first);
    assert.equal(second.state().page, 'Editor');
    assert.equal(second.state().draft.cardid, '0001213');
    second.tap('写真・アイコン');
    second.tap('写真を選ぶ');
    await tick();
    const uri = second.image.uri;
    db.wide = true;
    const third = await launch(second);
    assert.equal(third.state().wide, true);
    assert.equal(third.image.uri, uri);
    assert.equal(db.value, undefined);
    assert.equal(db.images, undefined);
    third.tap('閉じる');
    third.tap('編集に戻る');
    third.tap('保存');
    assert.deepEqual(db.images, photo.images);
    const card = JSON.parse(db.value).cards[0];
    assert.equal(card.store, '駅の書店');
    assert.equal(card.cardid, '0001213');
    assert.deepEqual(card.photos, {front: photo.key});
  });
}

test('画面再作成で一覧の検索を引き継ぎ、保存されている一覧が変わったら読み直す', async () => {
  const db = {value: JSON.stringify(fixture())};
  const first = await boot(db);
  first.tap('お気に入り');
  first.type('店名・番号・メモを検索', '書店');
  const next = await boot(db, undefined, {}, 'android', first.close());
  assert.equal(next.state().query, '書店');
  assert.equal(next.state().starred, true);
  next.tap('★ こもれび書店');
  next.tap('編集');
  next.type('会員番号', '1245');
  db.value = '{"cards":[],"groups":[]}';
  const last = await boot(db, undefined, {}, 'android', next.close());
  assert.equal(last.state().page, 'Home');
  assert.equal(last.state().wallet.cards.length, 0);
  assert.equal(db.value, '{"cards":[],"groups":[]}');
});

test('写真の選択中に画面を作り直したら以前の結果を破棄し、選択を繰り返さない', async () => {
  const db = {};
  let finish;
  let count = 0;
  const pick = () => new Promise(resolve => { count++; finish = resolve; });
  const app = await boot(db, pick);
  app.tap('＋ カードを追加');
  app.type('店名', '駅の書店');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  const next = await boot(db, pick, {}, 'android', app.close());
  finish(makePhoto('LATE'));
  await tick();
  assert.equal(count, 1);
  assert.equal(next.state().page, 'Photos');
  assert.equal(next.state().draft.store, '駅の書店');
  assert.equal(next.image, undefined);
  assert.equal(db.images, undefined);
  assert.equal(db.value, undefined);
});

for (const platform of ['android', 'ios']) {
  test(platform + 'で会員証の文字を拡大するときは追加ボタンと詳細の短い操作に合わせて行を整える', async () => {
    const db = {largeText: true, value: JSON.stringify(fixture())};
    const app = await boot(db, undefined, {}, platform);
    const add = '＋ カードを追加';
    assert.equal(app.buttonText(add).children[0].props.text, 'カード追加');
    assert.equal(app.buttonProps(add).accessibilityLabel, add);
    app.tap('★ こもれび書店');
    assert.ok(app.headings().includes('こもれび書店'));
    assert.ok(!app.labels().includes('カード'));
    for (const label of ['共有', '削除']) assert.equal(app.buttonProps(label).flex, undefined);
    assert.equal(app.buttonProps('番号をコピー').flex, 1);
    db.largeText = false;
    app.refresh();
    assert.ok(app.labels().includes('カード'));
    for (const label of ['共有', '削除']) assert.equal(app.buttonProps(label).flex, 1);
    app.tap('戻る');
    assert.equal(app.buttonText(add).children[0].props.text, add);
  });

  for (const view of ['largeText', 'wide']) {
    test(platform + 'の' + (view === 'largeText' ? '拡大した縦画面' : '横画面') + 'でキーボードを開いたまま会員証の入力先を移す', async () => {
      const db = {[view]: true};
      const app = await boot(db, undefined, {}, platform);
      assert.equal(app.buttonText('＋ カードを追加').children[0].props.text, 'カード追加');
      assert.equal(app.buttonText('最初のカードを追加').children[0].props.text, 'カードを追加');
      assert.ok(app.headings().includes('Catima'));
      for (const name of ['並べ替え', 'メニュー']) assert.equal(app.buttonProps(name).flex, 1);
      app.tap('＋ カードを追加');
      const labels = ['店名', '会員番号', 'バーコードの値', 'メモ'];
      const fields = labels.map(label => app.field(label).handle);
      function toggle(visible) {
        db.searchOnly = visible;
        app.refresh();
        assert.equal(app.scrollAreas(), 1);
        assert.ok(app.headings().includes('カードを追加'));
        assert.equal(app.pageProps().paddingVertical, view === 'wide' && visible ? 3 : 7);
        assert.equal(app.buttonText('残高・期限・グループ').children[0].props.text, '残高など');
        for (const action of ['戻る', '保存', '残高・期限・グループ']) app.buttonProps(action);
        for (const [i, label] of labels.entries()) {
          const field = app.field(label);
          assert.equal(field.handle === fields[i], true, label);
          assert.equal(field.props.disableFullscreenUI, platform === 'android' ? true : undefined, label);
        }
      }
      toggle(false);
      app.focus('店名');
      app.type('店名', '南');
      toggle(true);
      app.type('店名', '南館');
      assert.equal(app.enter('店名'), '会員番号');
      app.focus('店名', false);
      app.focus('会員番号');
      app.type('会員番号', '0003');
      toggle(false);
      toggle(true);
      app.type('会員番号', '000314159');
      assert.equal(app.enter('会員番号'), 'バーコードの値');
      app.focus('会員番号', false);
      assert.equal(app.enter('バーコードの値'), 'メモ');
      app.type('メモ', '予約');
      app.tap('残高・期限・グループ');
      for (const label of ['残高', '通貨コード', '有効開始日', '有効期限', '新しいグループ']) {
        assert.equal(app.field(label).props.disableFullscreenUI, platform === 'android' ? true : undefined, label);
      }
      app.type('残高', '42');
      app.tap('カード');
      assert.equal(app.state().draft.note, '予約');
      assert.equal(db.value, undefined);
      app.tap('保存');
      assert.equal(app.state().page, 'Detail');
      const saved = JSON.parse(db.value).cards[0];
      assert.equal(saved.cardid, '000314159');
      assert.equal(saved.store, '南館');
      assert.equal(saved.note, '予約');
      assert.equal(saved.balance, '42');
      assert.deepEqual(app.errors, []);
    });
  }

  test(platform + 'で空の店名と会員番号を離れたときだけ知らせ、修正して保存できる', async () => {
    const db = {};
    const app = await boot(db, undefined, {}, platform);
    app.tap('＋ カードを追加');
    const untouched = app.snapshots();
    app.focus('店名');
    app.focus('店名', false);
    app.focus('会員番号');
    app.focus('会員番号', false);
    assert.equal(app.snapshots(), untouched);
    db.dark = true;
    app.refresh();
    const warnings = () => app.labels().filter(s => s.endsWith('が未入力です'));
    assert.deepEqual(warnings(), ['店名が未入力です', 'カード番号が未入力です']);
    app.focus('店名');
    db.dark = false;
    app.refresh();
    assert.deepEqual(warnings(), ['カード番号が未入力です']);
    app.focus('会員番号');
    assert.deepEqual(warnings(), ['店名が未入力です']);
    assert.equal(db.value, undefined);
    app.tap('戻る');
    app.tap('＋ カードを追加');
    assert.deepEqual(warnings(), []);

    const store = app.field('店名').handle;
    const number = app.field('会員番号').handle;
    const check = (...errors) => {
      assert.equal(app.field('店名').handle, store);
      assert.equal(app.field('会員番号').handle, number);
      assert.deepEqual(app.labels().filter(s => s.endsWith('が未入力です')), errors);
    };
    check();
    const before = app.snapshots();
    app.focus('店名');
    app.type('店名', '　');
    check();
    assert.equal(app.enter('店名'), '会員番号');
    app.focus('店名', false);
    app.focus('会員番号');
    check('店名が未入力です');
    assert.equal(app.enter('会員番号'), 'バーコードの値');
    app.focus('会員番号', false);
    app.focus('バーコードの値');
    check('店名が未入力です', 'カード番号が未入力です');
    app.focus('会員番号');
    check('店名が未入力です');
    app.type('会員番号', '0', '0003', '000314159');
    app.focus('店名');
    check();
    app.type('店名', 'と', 'としょかん', '図書館📚');
    check();
    assert.equal(app.snapshots(), before);
    app.touch('保存', {beforeRelease: () => app.focus('店名', false)});
    assert.equal(app.state().page, 'Detail');
    const saved = JSON.parse(db.value).cards[0];
    assert.equal(saved.store, '図書館📚');
    assert.equal(saved.cardid, '000314159');
    assert.equal(app.errors.length, 0);
  });
}

// 変更の前後でRustのメモリが混ざらないように、毎回別のコードとして読み込む。
let revision = 0;
async function recompiled() {
  const {converted} = require('oxide-native/src/converted');
  return converted(await import('../generated/app.mjs?revision=' + ++revision));
}

for (const platform of ['android', 'ios']) {
  test(platform + 'でRustの再読み込みが中断しても元の欄で追記し、保存できる', async () => {
    const db = {};
    let fail = false;
    const app = await boot(db, undefined, {}, platform, undefined, manager => ({
      ...manager,
      completeRoot(...args) {
        if (fail) throw new Error('描画中断');
        return manager.completeRoot(...args);
      },
      registerEventHandler: handler => manager.registerEventHandler(handler),
    }));
    app.tap('＋ カードを追加');
    app.type('店名', '図書館');
    app.type('会員番号', '0001');
    const original = app.field('会員番号').handle;
    const bad = await recompiled();
    app.replace({...bad, load() { throw new Error('復元失敗'); }});
    assert.equal(app.errors.length, 1);
    app.type('会員番号', '00012');
    fail = true;
    app.replace(await recompiled());
    fail = false;
    assert.equal(app.errors.length, 2);
    assert.equal(app.field('会員番号').handle, original);
    assert.equal(original.value, '00012');
    app.type('会員番号', '000123');
    assert.equal(db.value, undefined);
    const next = await recompiled();
    app.replace(next);
    assert.equal(app.field('会員番号').handle, original);
    assert.equal(JSON.parse(next.store()).draft.cardid, '000123');
    app.type('会員番号', '0001234');
    app.tap('保存');
    assert.equal(JSON.parse(db.value).cards[0].cardid, '0001234');
  });
}

test('Rustの再読み込みだけでは保存済みカードを変更しない', async () => {
  const saved = JSON.stringify(fixture());
  const db = {value: saved};
  const app = await boot(db);
  const bad = await recompiled();
  app.replace({...bad, store() {
    const value = JSON.parse(bad.store());
    value.wallet.cards = [];
    return JSON.stringify(value);
  }});
  assert.equal(db.value, saved);
  assert.equal(app.errors.length, 1);
  app.tap('★ こもれび書店');
  assert.equal(app.state().page, 'Detail');
});

test('写真の選択中は最後のRustの再読み込みだけを選択後に反映する', async () => {
  const db = {};
  let send;
  let calls = 0;
  const pick = () => new Promise(resolve => { calls++; send = resolve; });
  const app = await boot(db, pick);
  app.tap('＋ カードを追加');
  app.type('店名', '書店');
  app.type('会員番号', '0001');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  let applied = [];
  app.replace(await recompiled(), () => applied.push(1));
  const next = await recompiled();
  app.replace(next, () => applied.push(2));
  assert.deepEqual(applied, []);
  const photo = makePhoto('FRONT');
  send(photo);
  await tick();
  assert.deepEqual(applied, [2]);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(next.store()).draft.photos.front, photo.key);
  assert.equal(db.images, undefined);
  app.tap('閉じる');
  app.tap('編集に戻る');
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards[0].photos.front, photo.key);
  assert.deepEqual(db.images.get(photo.key), photo.images.get(photo.key));
});

test('写真の選択中に元の画面を閉じたら待機中の再読み込みは反映しない', async () => {
  let send;
  const db = {};
  const app = await boot(db, () => new Promise(resolve => { send = resolve; }));
  app.tap('＋ カードを追加');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  let applied = false;
  app.replace(await recompiled(), () => { applied = true; });
  app.close();
  send(makePhoto('LATE'));
  await tick();
  assert.equal(applied, false);
  assert.equal(db.images, undefined);
  assert.equal(db.value, undefined);
});

test('復元で編集中の番号や並び順が変わる場合は切り替えを止めて元の下書きに戻る', async () => {
  const db = {order: 2};
  const app = await boot(db);
  app.tap('＋ カードを追加');
  app.type('店名', '書店');
  app.type('会員番号', '009');
  const handle = app.field('会員番号').handle;
  let accepted = 0;
  const accept = () => accepted++;
  const next = await recompiled();
  for (const change of [
    state => { state.draft.cardid = '9'; },
    state => { state.order = 1; },
  ]) {
    app.replace({...next, load(value) {
      const state = JSON.parse(value);
      change(state);
      return next.load(JSON.stringify(state));
    }}, accept);
    assert.equal(accepted, 0);
    assert.equal(app.field('会員番号').handle, handle);
    assert.equal(app.field('会員番号').handle.value, '009');
    assert.equal(db.value, undefined);
    assert.equal(db.order, 2);
  }
  app.replace({...next, load() { return []; }}, accept);
  app.replace({...next, store() { return '{'; }}, accept);
  assert.equal(accepted, 0);
  assert.equal(app.errors.length, 4);
  app.type('会員番号', '0091');
  app.replace(await recompiled(), accept);
  assert.equal(accepted, 1);
  app.tap('保存');
  assert.equal(JSON.parse(db.value).cards[0].cardid, '0091');
  assert.equal(db.order, 2);
});

test('写真選択後にRustの復元が失敗しても写真を選び直さずに保存できる', async () => {
  let selected;
  const photo = makePhoto('DRAFT');
  const db = {};
  const app = await boot(db, () => new Promise(resolve => { selected = resolve; }));
  app.tap('＋ カードを追加');
  app.type('店名', '写真店');
  app.type('会員番号', '000012');
  app.tap('写真・アイコン');
  app.tap('写真を選ぶ');
  await tick();
  let calls = 0;
  let registered = false;
  const next = await recompiled();
  app.replace({...next, load() { calls++; throw new Error('復元中断'); }}, () => { registered = true; });
  assert.equal(calls, 0);
  selected(photo);
  await tick();
  assert.equal(calls, 1);
  assert.equal(registered, false);
  assert.equal(app.errors.length, 1);
  assert.equal(db.images, undefined);
  assert.equal(db.value, undefined);
  app.tap('閉じる');
  app.tap('編集に戻る');
  app.tap('保存');
  const saved = JSON.parse(db.value).cards[0];
  assert.equal(saved.cardid, '000012');
  assert.equal(saved.photos.front, photo.key);
  assert.deepEqual(db.images, photo.images);
});
